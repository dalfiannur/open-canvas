//! Layers drawn to pixels of their own: the box they paint in, the elements of them alone, and
//! those elements rendered off screen by Rune's renderer, so a picture is what the window shows.

use open_pencil_native_model::{
    document::{Affine, Layer, Page, StrokeSide},
    paint::Effect,
    view::corners,
};
use rune::{App, AppSpec, Cx, El, el};
use rune_host::app::{headless_run::HeadlessRuntimeGuard, headless_stepper::HeadlessStepperConfig};

use super::{Builder, INTER, Item, Rasters, cull::Viewport, elements::items_to_els, fonts::Fonts};
use crate::webfonts::WebFonts;

/// Layers built alone on a clear ground, ready to be rendered at one scale.
pub struct Picture {
    items: Vec<Item>,
    /// In points: page units.
    size: (f32, f32),
    scale: f32,
}

/// The straight-alpha pixels of a rendered picture.
pub struct Image {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

/// Grows `bounds`, as `[left, top, right, bottom]`, to hold what `layer` paints: its box, what
/// its strokes and shadows reach past it, and its children unless it clips them.
fn reach(layer: &Layer, world: &Affine, bounds: &mut Option<[f64; 4]>) {
    if !layer.visible {
        return;
    }
    let points = corners(layer, world);
    let [mut left, mut top, mut right, mut bottom] = points.into_iter().fold(
        [f64::MAX, f64::MAX, f64::MIN, f64::MIN],
        |[left, top, right, bottom], (x, y)| [left.min(x), top.min(y), right.max(x), bottom.max(y)],
    );
    // How much a unit of the layer spans on the page.
    let scale = world.a.hypot(world.b);
    if !layer.strokes.is_empty() {
        let outside = match layer.stroke_side {
            StrokeSide::Outside => f64::from(layer.stroke_weight),
            StrokeSide::Center => f64::from(layer.stroke_weight) / 2.0,
            StrokeSide::Inside => 0.0,
        } * scale;
        [left, top] = [left - outside, top - outside];
        [right, bottom] = [right + outside, bottom + outside];
    }
    let [mut before_x, mut before_y, mut past_x, mut past_y] = [0.0_f64; 4];
    for effect in &layer.effects {
        match *effect {
            Effect::DropShadow { shadow, .. } => {
                let spread = f64::from(shadow.radius + shadow.spread.max(0.0));
                let [x, y] = shadow.offset.map(f64::from);
                before_x = before_x.max((spread - x) * scale);
                before_y = before_y.max((spread - y) * scale);
                past_x = past_x.max((spread + x) * scale);
                past_y = past_y.max((spread + y) * scale);
            }
            Effect::LayerBlur(radius) => {
                let blur = f64::from(radius) * scale;
                [before_x, before_y] = [before_x.max(blur), before_y.max(blur)];
                [past_x, past_y] = [past_x.max(blur), past_y.max(blur)];
            }
            Effect::InnerShadow(_) | Effect::BackgroundBlur(_) => {}
        }
    }
    let own = [
        left - before_x,
        top - before_y,
        right + past_x,
        bottom + past_y,
    ];
    let [l, t, r, b] = bounds.unwrap_or(own);
    *bounds = Some([l.min(own[0]), t.min(own[1]), r.max(own[2]), b.max(own[3])]);
    if !layer.clips && layer.boolean.is_none() {
        for child in &layer.children {
            reach(child, &world.then_after(&child.transform), bounds);
        }
    }
}

impl Picture {
    /// The layers `ids` of `page`, none inside another, as they stand together, at `scale`
    /// pixels to a point; none where nothing of them shows.
    #[expect(clippy::cast_possible_truncation, reason = "a picture is screen-scale")]
    pub fn of(page: &Page, ids: &[u32], scale: f32, fonts: &WebFonts) -> Option<Self> {
        let placed: Vec<(&Layer, Affine, Affine)> = ids
            .iter()
            .filter_map(|&id| {
                let (layer, world) = page.with_world(id)?;
                let parent = match page.parent_of(id) {
                    Some(parent) => page.with_world(parent.id)?.1,
                    None => Affine::IDENTITY,
                };
                Some((layer, parent, world))
            })
            .collect();
        let mut bounds = None;
        for (layer, _, world) in &placed {
            reach(layer, world, &mut bounds);
        }
        let [left, top, right, bottom] = bounds?;
        // Whole points, so a box a fraction wide is not cut.
        let size = [right - left, bottom - top].map(|side| (side - 1e-6).ceil() as f32);
        if size.iter().any(|&side| side < 1.0) {
            return None;
        }
        let mut notes = super::Notes::default();
        let mut rasters = Rasters::new();
        let mut builder = Builder {
            written: None,
            outer: Affine::IDENTITY,
            field: None,
            notes: &mut notes,
            fonts: Fonts::new(fonts),
            resolution: f64::from(scale),
            rasters: &mut rasters,
        };
        let mut items = Vec::new();
        for (layer, parent, _) in placed {
            builder.layer(layer, &parent, (left, top), 1.0, &mut items);
        }
        Some(Self {
            items,
            size: (size[0], size[1]),
            scale,
        })
    }

    /// Draws the picture off screen. It takes a graphics device of its own, so it is for a
    /// thread other than the window's.
    pub fn render(self) -> Result<Image, String> {
        // Scoped to this thread: the window stays what it is.
        let _headless = HeadlessRuntimeGuard::enter();
        let (size, scale) = (self.size, self.scale);
        let spec = AppSpec {
            fonts: &[INTER],
            ..AppSpec::new("Export", size, Self::empty, view)
        };
        let config = HeadlessStepperConfig {
            size: Some(size),
            scale,
            transparent: true,
            gpu_timestamps: false,
            ..HeadlessStepperConfig::default()
        };
        let mut stepper = App::new_with(spec, move || self).headless_stepper(config)?;
        let (frame, _) = stepper.step_and_read_rgba()?;
        Ok(Image {
            width: frame.width,
            height: frame.height,
            rgba: frame.bytes,
        })
    }

    fn empty() -> Self {
        Self {
            items: Vec::new(),
            size: (1.0, 1.0),
            scale: 1.0,
        }
    }
}

fn view(picture: &Picture, _: &mut Cx<Picture>) -> El {
    let (width, height) = picture.size;
    let all = Viewport {
        visible: [0.0, 0.0, width, height],
        zoom: picture.scale,
    };
    el().size(width, height)
        .children(items_to_els(&picture.items, picture.size, all))
}
