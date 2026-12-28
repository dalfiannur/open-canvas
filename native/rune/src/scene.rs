//! A page as Rune elements in page space, which the window's camera pans and zooms. Each layer's
//! body is flattened into one `Shape` per run of layers between text and clips; text is an element
//! at the layer's corner; a frame that clips and has no rotation is an element with a clip. A blur
//! or a shadow cast by a layer's painted pixels is an element around the layer and its children; a
//! box's shadows are elements of their own; an angular or diamond gradient, and an image fill, is
//! an image of the paint (`raster`), masked by the shape.

mod body;
mod compose;
mod effects;
mod elements;
mod geometry;
mod paint;

use std::collections::{BTreeMap, HashMap};

use open_pencil_native_model::{
    document::{Affine, Align as TextAlign, Layer, Page},
    view::page_bounds,
};
use rune::{BlendMode, Color, El, Pixels, Shadow, Shape, TextStyle};

use self::{
    elements::items_to_els,
    geometry::{Frame, f},
};

const WHITE: Color = Color {
    r: 1.0,
    g: 1.0,
    b: 1.0,
    a: 1.0,
};

/// The images of rasterized paints, by layer and paint, at one resolution: a layer that only
/// moves keeps its image.
pub type Rasters = HashMap<(u32, usize), Pixels>;

/// A page built into elements, placed so that its layers' bounds start at the corner.
pub struct Scene {
    /// The page point at the scene's corner.
    pub origin: [f32; 2],
    /// The size of the page's layers' bounds.
    pub size: (f32, f32),
    items: Vec<Item>,
    /// Where the picture departs from what the layers say.
    pub notes: Notes,
}

impl Scene {
    /// Builds a page, rasterizing what Rune cannot paint at `resolution` pixels per page unit
    /// unless `rasters`, made at that resolution, holds it already.
    #[must_use]
    #[expect(clippy::cast_possible_truncation, reason = "a page is screen-scale")]
    pub fn build(page: &Page, resolution: f64, rasters: &mut Rasters) -> Self {
        let [left, top, right, bottom] = page_bounds(page).unwrap_or([0.0; 4]);
        let mut notes = Notes::default();
        let mut items = Vec::new();
        let page_to_scene = Affine {
            tx: -left,
            ty: -top,
            ..Affine::IDENTITY
        };
        let mut builder = Builder {
            notes: &mut notes,
            resolution,
            rasters,
        };
        builder.siblings(&page.layers, &page_to_scene, (0.0, 0.0), 1.0, &mut items);
        Self {
            origin: [left as f32, top as f32],
            size: ((right - left) as f32, (bottom - top) as f32),
            items,
            notes,
        }
    }

    #[must_use]
    pub fn elements(&self) -> Vec<El> {
        items_to_els(&self.items, self.size)
    }
}

/// Where the picture departs from what the layer says, by cause, printed at the end.
#[derive(Default)]
pub struct Notes(pub BTreeMap<&'static str, usize>);

impl Notes {
    fn note(&mut self, cause: &'static str) {
        *self.0.entry(cause).or_default() += 1;
    }
}

enum Item {
    /// Shapes in the coordinates of the clip (or picture) that holds them.
    Run(Shape),
    Text {
        at: [f32; 2],
        width: f32,
        wrap: bool,
        align: TextAlign,
        style: TextStyle,
        color: Color,
        characters: String,
    },
    Clip {
        rect: [f32; 4],
        radii: [f32; 4],
        items: Vec<Self>,
    },
    /// `content` kept where `mask` covers, both in the coordinates of `rect`, whose box they fill.
    Masked {
        rect: [f32; 4],
        content: Vec<Self>,
        mask: Vec<Self>,
    },
    /// Items composited onto what is under them with a blend mode.
    Blended { mode: BlendMode, items: Vec<Self> },
    /// An image filling the box it is put in.
    Raster { size: [f32; 2], pixels: Pixels },
    /// An upright rounded box that casts a shadow, or blurs what is behind it.
    Box {
        rect: [f32; 4],
        radii: [f32; 4],
        shadow: Option<Shadow>,
        /// Keep an outer shadow out from under the box.
        knockout: bool,
        backdrop: f32,
    },
    /// A layer and its children drawn together, blurred or casting shadows from what they paint.
    Layered {
        blur: f32,
        casts: Vec<Shadow>,
        items: Vec<Self>,
    },
}

/// What a layer's tree adds to the picture, in order.
struct Builder<'a> {
    notes: &'a mut Notes,
    /// Pixels per page unit of the images of rasterized paints.
    resolution: f64,
    rasters: &'a mut Rasters,
}

/// The family every text is set in, the one CanvasKit draws with, whose weight axis covers every
/// style a layer names.
pub const INTER: &[u8] = include_bytes!("../../../packages/core/assets/InterVariable.ttf");

impl Builder<'_> {
    fn layer(
        &mut self,
        layer: &Layer,
        parent: &Affine,
        origin: (f64, f64),
        inherited: f32,
        out: &mut Vec<Item>,
    ) {
        if !layer.visible {
            return;
        }
        let world = parent.then_after(&layer.transform);
        let opacity = inherited * layer.opacity;
        let frame = Frame { world, origin };
        let effects = self.effects(layer, &frame, opacity);
        let mut items = effects.under;
        self.body(layer, &frame, opacity, &mut items);
        items.extend(effects.over);
        if let Some(masked) = self.masked_stroke(layer, &frame, opacity) {
            items.push(masked);
        }
        if let Some(t) = &layer.text {
            self.text(layer, t, &frame, opacity, &mut items);
        }
        self.children(layer, &frame, opacity, &mut items);
        if effects.blur > 0.0 || !effects.casts.is_empty() {
            items = vec![Item::Layered {
                blur: effects.blur,
                casts: effects.casts,
                items,
            }];
        }
        self.blended(layer.blend, items, out);
    }

    fn children(&mut self, layer: &Layer, frame: &Frame, opacity: f32, out: &mut Vec<Item>) {
        let (world, origin) = (frame.world, frame.origin);
        if layer.children.is_empty() {
            return;
        }
        if layer.clips && frame.axis_aligned() {
            let (cx, cy) = world.apply(0.0, 0.0);
            let rect = [
                f(cx - origin.0),
                f(cy - origin.1),
                f(layer.size[0] * world.a),
                f(layer.size[1] * world.d),
            ];
            let mut items = Vec::new();
            self.siblings(&layer.children, &world, (cx, cy), opacity, &mut items);
            out.push(Item::Clip {
                rect,
                radii: layer.corner_radii.map(|r| r * frame.scale()),
                items,
            });
        } else {
            if layer.clips {
                self.notes
                    .note("clip on a rotated or flipped frame: children not clipped");
            }
            self.siblings(&layer.children, &world, origin, opacity, out);
        }
    }
}
