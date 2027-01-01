//! A page as Rune elements in page space, which the window's camera pans and zooms. Each layer's
//! body is flattened into one `Shape` per run of layers between text and clips; text is an element
//! at the layer's corner; a frame that clips and has no rotation is an element with a clip. A blur
//! or a shadow cast by a layer's painted pixels is an element around the layer and its children; a
//! box's shadows are elements of their own; an angular or diamond gradient, and an image fill, is
//! an image of the paint (`raster`), masked by the shape.

mod blend;
mod body;
mod compose;
mod cull;
mod effects;
mod elements;
mod export;
mod fonts;
mod geometry;
mod layout;
mod paint;
mod rich;

pub(crate) use paint::scene_color;
use std::collections::{BTreeMap, HashMap};

use open_pencil_native_model::{
    compose::Blend,
    document::{Affine, Layer, Page},
    layout::Measure,
    text::Align as TextAlign,
    view::page_bounds,
};
use rune::{Color, El, Pixels, Shadow, Shape, TextStyle};

use self::{
    cull::{Bounds, Viewport, union},
    elements::items_to_els,
    fonts::Fonts,
    geometry::{Frame, f},
};
use crate::webfonts::{Face, WebFonts};

pub use export::Picture;

const WHITE: Color = Color {
    r: 1.0,
    g: 1.0,
    b: 1.0,
    a: 1.0,
};

/// The images of rasterized paints, by layer and paint, at one resolution: a layer that only
/// moves keeps its image.
pub type Rasters = HashMap<(u32, usize), Pixels>;

/// Sizes texts for auto layout with the fonts the window draws them in.
pub struct TextMeasure<'a> {
    pub fonts: &'a WebFonts,
}

impl Measure for TextMeasure<'_> {
    fn text(&mut self, layer: &Layer, width: Option<f64>) -> Option<[f64; 2]> {
        let mut builder = Builder {
            written: None,
            outer: Affine::IDENTITY,
            field: None,
            notes: &mut Notes::default(),
            fonts: Fonts::new(self.fonts),
            resolution: 1.0,
            rasters: &mut Rasters::new(),
        };
        layer
            .text
            .as_ref()
            .map(|text| builder.text_size(layer, text, width))
    }
}

/// A page built into elements, placed so that its layers' bounds start at the corner.
pub struct Scene {
    /// The page point at the scene's corner.
    pub origin: [f32; 2],
    /// The size of the page's layers' bounds.
    pub size: (f32, f32),
    items: Vec<Item>,
    /// Where the picture departs from what the layers say.
    pub notes: Notes,
    /// How the field typed into stands, for the text left out to be written.
    pub field: Option<Field>,
}

/// Where a text being written stands, and how it is set.
pub struct Field {
    /// Its top left corner, in the scene's units.
    pub at: [f32; 2],
    pub width: f32,
    pub align: TextAlign,
    pub style: TextStyle,
    pub color: Color,
}

impl Scene {
    /// Builds a page, rasterizing what Rune cannot paint at `resolution` pixels per page unit
    /// unless `rasters`, made at that resolution, holds it already. The text of the layer
    /// `written` is left for a field to show.
    #[must_use]
    #[expect(clippy::cast_possible_truncation, reason = "a page is screen-scale")]
    pub fn build(
        page: &Page,
        resolution: f64,
        rasters: &mut Rasters,
        fonts: &WebFonts,
        written: Option<u32>,
    ) -> Self {
        let [left, top, right, bottom] = page_bounds(page).unwrap_or([0.0; 4]);
        let mut notes = Notes::default();
        let mut items = Vec::new();
        let page_to_scene = Affine {
            tx: -left,
            ty: -top,
            ..Affine::IDENTITY
        };
        let mut builder = Builder {
            written,
            outer: Affine::IDENTITY,
            field: None,
            notes: &mut notes,
            fonts: Fonts::new(fonts),
            resolution,
            rasters,
        };
        builder.siblings(&page.layers, &page_to_scene, (0.0, 0.0), 1.0, &mut items);
        let field = builder.field.take();
        Self {
            origin: [left as f32, top as f32],
            size: ((right - left) as f32, (bottom - top) as f32),
            items,
            notes,
            field,
        }
    }

    /// The elements of what shows in `visible`, `[left, top, right, bottom]` in the scene's
    /// units, at `zoom` screen points to one of them.
    #[must_use]
    pub fn elements(&self, visible: [f32; 4], zoom: f32) -> Vec<El> {
        items_to_els(&self.items, self.size, Viewport { visible, zoom })
    }
}

/// Where the picture departs from what the layer says, by cause, printed at the end.
#[derive(Default)]
pub struct Notes {
    pub causes: BTreeMap<&'static str, usize>,
    /// The texts and ranges whose face is neither installed nor fetched yet, by face.
    pub missing_fonts: HashMap<Face, usize>,
}

impl Notes {
    fn note(&mut self, cause: &'static str) {
        *self.causes.entry(cause).or_default() += 1;
    }

    fn missing_font(&mut self, face: &Face) {
        match self.missing_fonts.get_mut(face) {
            Some(count) => *count += 1,
            None => {
                self.missing_fonts.insert(face.clone(), 1);
            }
        }
    }
}

enum Item {
    /// Shapes in the coordinates of the clip (or picture) that holds them.
    Run(Shape),
    /// A layer's strokes of one width, left out where it is too thin to see.
    Stroke { width: f32, shape: Shape },
    Text {
        at: [f32; 2],
        width: f32,
        wrap: bool,
        align: TextAlign,
        style: TextStyle,
        /// The largest size any of it is set in, in the scene's units.
        largest: f32,
        /// Every line takes the style's line height, whatever its sizes.
        fixed_lines: bool,
        color: Color,
        characters: String,
        rich: Option<Box<rich::Rich>>,
        /// The line it is cut short after, with an ellipsis.
        max_lines: Option<usize>,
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
    Blended {
        blend: Blend,
        bounds: Bounds,
        items: Vec<Self>,
    },
    /// A layer's items and its children's, none of which paint past `bounds`.
    Layer { bounds: Bounds, items: Vec<Self> },
    /// Items built upright in a turned or mirrored layer's own space, drawn through `matrix`
    /// (`[a, b, c, d]`) about the layer's corner at `at`: texts and clips, which only stand so.
    Turned {
        at: [f32; 2],
        size: [f32; 2],
        matrix: [f32; 4],
        items: Vec<Self>,
    },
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
    /// The layer whose text a field shows, and where that field stands once it is reached.
    written: Option<u32>,
    /// What takes a point of the turned layer being built upright to the page's, for what
    /// stands over the scene.
    outer: Affine,
    field: Option<Field>,
    notes: &'a mut Notes,
    fonts: Fonts<'a>,
    /// Pixels per page unit of the images of rasterized paints.
    resolution: f64,
    rasters: &'a mut Rasters,
}

/// The bundled font, the one CanvasKit draws with: the window's own, and that of a layer naming
/// Inter or a font that is neither installed nor fetched.
pub const INTER: &[u8] = include_bytes!("../../../packages/core/assets/InterVariable.ttf");

impl Builder<'_> {
    /// Adds a layer and its children, and returns the box they paint in.
    fn layer(
        &mut self,
        layer: &Layer,
        parent: &Affine,
        origin: (f64, f64),
        inherited: f32,
        out: &mut Vec<Item>,
    ) -> Option<Bounds> {
        if !layer.visible {
            return None;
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
            if self.written == Some(layer.id) {
                self.field = Some(self.field_of(layer, t, &frame, opacity));
            } else if frame.axis_aligned() {
                self.text(layer, t, &frame, opacity, &mut items);
            } else {
                self.turned(layer, &frame, &mut items, |builder, upright, out| {
                    builder.text(layer, t, upright, opacity, out);
                });
            }
        }
        let children = self.children(layer, &frame, opacity, &mut items);
        let bounds = cull::reach(
            layer,
            &frame,
            union(Some(cull::painted(layer, &frame)), children),
        );
        if effects.blur > 0.0 || !effects.casts.is_empty() {
            items = vec![Item::Layered {
                blur: effects.blur,
                casts: effects.casts,
                items,
            }];
        }
        let mut drawn = Vec::new();
        compose::blended(layer.blend, bounds, items, &mut drawn);
        if !drawn.is_empty() {
            out.push(Item::Layer {
                bounds,
                items: drawn,
            });
        }
        Some(bounds)
    }

    /// Adds a layer's children, and returns the box they paint in past the layer's own.
    fn children(
        &mut self,
        layer: &Layer,
        frame: &Frame,
        opacity: f32,
        out: &mut Vec<Item>,
    ) -> Option<Bounds> {
        let (world, origin) = (frame.world, frame.origin);
        // A boolean operation's layers make its outline and are not drawn themselves.
        if layer.children.is_empty() || layer.boolean.is_some() {
            return None;
        }
        if !layer.clips {
            return self.siblings(&layer.children, &world, origin, opacity, out);
        }
        if frame.axis_aligned() {
            self.clipped(layer, frame, opacity, out);
        } else {
            self.turned(layer, frame, out, |builder, upright, out| {
                builder.clipped(layer, upright, opacity, out);
            });
        }
        // Clipped to the layer's box.
        None
    }

    /// Adds a layer's children, kept inside its box, which stands upright in `frame`.
    fn clipped(&mut self, layer: &Layer, frame: &Frame, opacity: f32, out: &mut Vec<Item>) {
        let (world, origin) = (frame.world, frame.origin);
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
    }

    /// Builds with `build` in the layer's own space, at the size it shows, and draws what that
    /// adds turned and mirrored as `frame` is.
    fn turned(
        &mut self,
        layer: &Layer,
        frame: &Frame,
        out: &mut Vec<Item>,
        build: impl FnOnce(&mut Self, &Frame, &mut Vec<Item>),
    ) {
        let world = frame.world;
        let scale = world.a.hypot(world.b);
        if scale <= 0.0 {
            return;
        }
        let upright = Frame {
            world: Affine {
                a: scale,
                d: scale,
                ..Affine::IDENTITY
            },
            origin: (0.0, 0.0),
        };
        let outer = self.outer;
        self.outer = outer.then_after(&world.then_after(&Affine {
            a: scale.recip(),
            d: scale.recip(),
            ..Affine::IDENTITY
        }));
        let mut items = Vec::new();
        build(self, &upright, &mut items);
        self.outer = outer;
        if !items.is_empty() {
            out.push(Item::Turned {
                at: frame.point(0.0, 0.0),
                size: layer.size.map(|side| f(side * scale)),
                matrix: [world.a, world.b, world.c, world.d].map(|value| f(value / scale)),
                items,
            });
        }
    }
}
