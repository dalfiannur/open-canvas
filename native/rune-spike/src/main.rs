//! Draws one page of a `.fig` file with Rune, headless, to set beside CanvasKit's export.
//!
//! ```sh
//! SPIKE_FIG=design.fig env -u DISPLAY -u WAYLAND_DISPLAY \
//!     cargo run -- --snap rune.png --scale 1
//! ```
//!
//! The first layer of the page is the viewport: its box is the picture, as the CLI's export
//! takes it. `SPIKE_PAGE` picks another page, counting from 0. Each layer's body is flattened
//! into one `Shape` per run of layers between text and clips; text is an element at the layer's
//! corner; a frame that clips and has no rotation is an element with a clip. A blur or a shadow
//! cast by a layer's painted pixels is an element around the layer and its children; a box's
//! shadows are elements of their own; an angular or diamond gradient, and an image fill, is an
//! image of the paint (`raster`), masked by the shape.

#![allow(
    dead_code,
    reason = "the document model is shared with the egui window, which uses more"
)]
#![allow(
    unfulfilled_lint_expectations,
    reason = "the model's expectations are the window's; the spike reads what they say is unread"
)]

#[path = "../../src/bitmap.rs"]
mod bitmap;
#[path = "../../src/document.rs"]
mod document;
#[path = "../../src/network.rs"]
mod network;
#[path = "../../src/paint.rs"]
mod paint;
mod raster;

use std::{
    collections::BTreeMap,
    env, fs,
    process::ExitCode,
    sync::{Mutex, OnceLock},
};

use document::{Affine, Align as TextAlign, Document, Layer, LineHeight, Outline, PathCommand};
use paint::{Effect, Fill, GradientKind, Rgba};
use rune::{
    Align, AppSpec, BlendMode, Color, Cx, El, FillRule, LineCap, LineJoin, Path, Pixels, Shadow,
    Shape, ShapeGradient, StrokeStyle, TextStyle, canvas, el, text,
};

/// The largest layer blur Rune draws, in pixels of standard deviation.
const MAX_BLUR_SIGMA: f32 = 64.0;
/// The largest side of the image a gradient is rasterized into.
const MAX_RASTER_SIDE: f64 = 4096.0;
const WHITE: Color = Color {
    r: 1.0,
    g: 1.0,
    b: 1.0,
    a: 1.0,
};

/// Where the picture departs from what the layer says, by cause, printed at the end.
#[derive(Default)]
struct Notes(BTreeMap<&'static str, usize>);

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
        items: Vec<Item>,
    },
    /// `content` kept where `mask` covers, both in the coordinates of `rect`, whose box they fill.
    Masked {
        rect: [f32; 4],
        content: Vec<Item>,
        mask: Shape,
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
        items: Vec<Item>,
    },
}

struct State {
    size: (f32, f32),
    items: Vec<Item>,
}

/// The sRGB transfer function's inverse: an encoded channel in 0..=1 as light.
fn srgb_decode(c: f32) -> f32 {
    if c <= 0.040_45 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// A document color, in sRGB, as the linear-light `Color` Rune takes; alpha is not encoded.
fn color(c: Rgba, opacity: f32) -> Color {
    let [r, g, b, a] = c.0;
    Color {
        r: srgb_decode(r),
        g: srgb_decode(g),
        b: srgb_decode(b),
        a: a * opacity,
    }
}

#[expect(clippy::cast_possible_truncation, reason = "Rune draws in f32")]
fn f(v: f64) -> f32 {
    v as f32
}

/// What a layer's tree adds to the picture, in order.
struct Builder<'a> {
    notes: &'a mut Notes,
}

/// A layer's own space to the coordinates of the run it draws into.
struct Frame {
    world: Affine,
    /// The page position of the nearest clip's corner; run coordinates are page minus this.
    origin: (f64, f64),
}

impl Frame {
    fn point(&self, x: f32, y: f32) -> [f32; 2] {
        let (px, py) = self.world.apply(f64::from(x), f64::from(y));
        [f(px - self.origin.0), f(py - self.origin.1)]
    }

    fn scale(&self) -> f32 {
        f(self.world.a.hypot(self.world.b))
    }

    fn axis_aligned(&self) -> bool {
        self.world.b.abs() < 1e-9
            && self.world.c.abs() < 1e-9
            && self.world.a > 0.0
            && self.world.d > 0.0
    }
}

/// The family every text is set in, the one CanvasKit draws with, whose weight axis covers every
/// style a layer names.
const INTER: &[u8] = include_bytes!("../../../packages/core/assets/InterVariable.ttf");

/// The font's own line height per em, what a layer's automatic line height and its percentages
/// are of: ascent, descent, and line gap from the `hhea` table.
fn natural_line_height() -> f32 {
    static EM: OnceLock<f32> = OnceLock::new();
    *EM.get_or_init(|| {
        let face = ttf_parser::Face::parse(INTER, 0).expect("the bundled Inter is a font");
        let height =
            i32::from(face.ascender()) - i32::from(face.descender()) + i32::from(face.line_gap());
        #[expect(clippy::cast_precision_loss, reason = "font units are small")]
        {
            height as f32 / f32::from(face.units_per_em())
        }
    })
}

const KAPPA: f32 = 0.552_284_75;

fn rect_path(frame: &Frame, w: f32, h: f32, radii: [f32; 4], grow: f32) -> Path {
    let limit = (w.min(h) / 2.0 + grow).max(0.0);
    let [tl, tr, br, bl] = radii.map(|r| (r + grow).clamp(0.0, limit));
    let (x0, y0, x1, y1) = (-grow, -grow, w + grow, h + grow);
    let p = |x, y| frame.point(x, y);
    let mut path = Path::new().move_to(p(x0 + tl, y0));
    path = path.line_to(p(x1 - tr, y0));
    path = path.cubic_to(
        p(x1 - tr + tr * KAPPA, y0),
        p(x1, y0 + tr - tr * KAPPA),
        p(x1, y0 + tr),
    );
    path = path.line_to(p(x1, y1 - br));
    path = path.cubic_to(
        p(x1, y1 - br + br * KAPPA),
        p(x1 - br + br * KAPPA, y1),
        p(x1 - br, y1),
    );
    path = path.line_to(p(x0 + bl, y1));
    path = path.cubic_to(
        p(x0 + bl - bl * KAPPA, y1),
        p(x0, y1 - bl + bl * KAPPA),
        p(x0, y1 - bl),
    );
    path = path.line_to(p(x0, y0 + tl));
    path = path.cubic_to(
        p(x0, y0 + tl - tl * KAPPA),
        p(x0 + tl - tl * KAPPA, y0),
        p(x0 + tl, y0),
    );
    path.close()
}

fn ellipse_path(frame: &Frame, w: f32, h: f32, grow: f32) -> Path {
    let (rx, ry) = ((w / 2.0 + grow).max(0.0), (h / 2.0 + grow).max(0.0));
    let (cx, cy) = (w / 2.0, h / 2.0);
    let p = |x, y| frame.point(x, y);
    Path::new()
        .move_to(p(cx + rx, cy))
        .cubic_to(
            p(cx + rx, cy + ry * KAPPA),
            p(cx + rx * KAPPA, cy + ry),
            p(cx, cy + ry),
        )
        .cubic_to(
            p(cx - rx * KAPPA, cy + ry),
            p(cx - rx, cy + ry * KAPPA),
            p(cx - rx, cy),
        )
        .cubic_to(
            p(cx - rx, cy - ry * KAPPA),
            p(cx - rx * KAPPA, cy - ry),
            p(cx, cy - ry),
        )
        .cubic_to(
            p(cx + rx * KAPPA, cy - ry),
            p(cx + rx, cy - ry * KAPPA),
            p(cx + rx, cy),
        )
        .close()
}

/// One path per subpath of the outline, for drawing them one at a time: Rune's triangulator fills
/// wedges between the contours of a stroke's outline, which crosses itself where its segments
/// meet, when it is given them together.
fn outline_subpaths(frame: &Frame, outline: &Outline) -> Vec<Path> {
    let mut starts: Vec<usize> = outline
        .commands
        .iter()
        .enumerate()
        .filter_map(|(at, c)| matches!(c, PathCommand::Move(_)).then_some(at))
        .collect();
    if starts.first() != Some(&0) {
        starts.insert(0, 0);
    }
    starts.push(outline.commands.len());
    starts
        .windows(2)
        .map(|w| {
            let part = Outline {
                commands: outline.commands[w[0]..w[1]].to_vec(),
                even_odd: outline.even_odd,
            };
            outline_path(frame, &part)
        })
        .collect()
}

fn outline_path(frame: &Frame, outline: &Outline) -> Path {
    let mut path = Path::new();
    // Whether a subpath is begun: after a close, a line begins the next one where it ends, and a
    // curve with nothing to leave from is dropped.
    let mut open = false;
    for command in &outline.commands {
        match *command {
            PathCommand::Move(p) => {
                path = path.move_to(frame.point(p[0], p[1]));
                open = true;
            }
            PathCommand::Line(p) if open => path = path.line_to(frame.point(p[0], p[1])),
            PathCommand::Line(p) => {
                path = path.move_to(frame.point(p[0], p[1]));
                open = true;
            }
            PathCommand::Cubic(a, b, c) if open => {
                path = path.cubic_to(
                    frame.point(a[0], a[1]),
                    frame.point(b[0], b[1]),
                    frame.point(c[0], c[1]),
                );
            }
            PathCommand::Cubic(..) => {}
            PathCommand::Close if open => {
                path = path.close();
                open = false;
            }
            PathCommand::Close => {}
        }
    }
    path
}

/// The paths of a layer's body and the rule each fills by.
fn body_paths(layer: &Layer, frame: &Frame) -> Vec<(Path, FillRule)> {
    let (w, h) = (f(layer.size[0]), f(layer.size[1]));
    match layer.shape {
        document::Shape::Rectangle => vec![(
            rect_path(frame, w, h, layer.corner_radii, 0.0),
            FillRule::NonZero,
        )],
        document::Shape::Ellipse => vec![(ellipse_path(frame, w, h, 0.0), FillRule::NonZero)],
        document::Shape::Outlines => layer
            .shape_outlines()
            .iter()
            .map(|outline| {
                let rule = if outline.even_odd {
                    FillRule::EvenOdd
                } else {
                    FillRule::NonZero
                };
                (outline_path(frame, outline), rule)
            })
            .collect(),
        document::Shape::None => Vec::new(),
    }
}

/// The box of a layer in run coordinates, grown by `pad` on every side.
fn bounds_of(layer: &Layer, frame: &Frame, pad: f64) -> [f64; 4] {
    let (w, h) = (layer.size[0], layer.size[1]);
    let corners = [(0.0, 0.0), (w, 0.0), (w, h), (0.0, h)].map(|(x, y)| frame.world.apply(x, y));
    let min =
        |pick: fn(&(f64, f64)) -> f64| corners.iter().map(pick).fold(f64::MAX, f64::min) - pad;
    let max =
        |pick: fn(&(f64, f64)) -> f64| corners.iter().map(pick).fold(f64::MIN, f64::max) + pad;
    let (x0, y0) = (min(|c| c.0), min(|c| c.1));
    [
        x0 - frame.origin.0,
        y0 - frame.origin.1,
        max(|c| c.0) - x0,
        max(|c| c.1) - y0,
    ]
}

/// A paint Rune has none for, sampled at every pixel of the layer's box and kept where the
/// layer's body covers.
fn rastered(layer: &Layer, frame: &Frame, fill: &Fill, opacity: f32) -> Option<Item> {
    let [x, y, w, h] = bounds_of(layer, frame, 0.0);
    let (x, y) = (x.floor(), y.floor());
    let (w, h) = (
        (w.ceil() + 1.0).clamp(1.0, MAX_RASTER_SIDE),
        (h.ceil() + 1.0).clamp(1.0, MAX_RASTER_SIDE),
    );
    // A pixel of the image, by its center, to the page.
    let pixel_to_page = Affine {
        tx: frame.origin.0 + x + 0.5,
        ty: frame.origin.1 + y + 0.5,
        ..Affine::IDENTITY
    };
    let pixel_to_layer = frame.world.inverse()?.then_after(&pixel_to_page);
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "clamped to 1..=MAX_RASTER_SIDE"
    )]
    let (columns, rows) = (w as u32, h as u32);
    let rgba = raster::pixels(fill, layer.size, &pixel_to_layer, [columns, rows], opacity)?;
    let local = Frame {
        world: frame.world,
        origin: (frame.origin.0 + x, frame.origin.1 + y),
    };
    let mask = body_paths(layer, &local)
        .iter()
        .fold(Shape::new(), |mask, (path, rule)| {
            mask.fill_path_with(path, *rule, WHITE)
        });
    Some(Item::Masked {
        rect: [f(x), f(y), f(w), f(h)],
        content: vec![Item::Raster {
            size: [f(w), f(h)],
            pixels: Pixels::from_rgba(columns, rows, rgba),
        }],
        mask,
    })
}

/// What a layer's effects add around it: boxes under and over its body, and what its pixels as a
/// whole are drawn through.
#[derive(Default)]
struct Effects {
    under: Vec<Item>,
    over: Vec<Item>,
    blur: f32,
    casts: Vec<Shadow>,
}

/// The gradient of a paint, or none for a flat one. Rune's linear gradient has no transform of
/// its own: its bands stay perpendicular to the line from start to end, where Figma's skew with a
/// layer that is not square. Its radial one is an ellipse that rotates but does not shear, so a
/// sheared gradient space is drawn as the ellipse on the axes the transform gives.
fn gradient_of(fill: &Fill, frame: &Frame, size: [f64; 2], opacity: f32) -> Option<ShapeGradient> {
    let Fill::Gradient {
        kind: kind @ (GradientKind::Linear | GradientKind::Radial),
        stops,
        to_gradient,
    } = fill
    else {
        return None;
    };
    let inverse = to_gradient.inverse()?;
    // A point of gradient space as a point of the run.
    let at = |gx: f64, gy: f64| {
        let (nx, ny) = inverse.apply(gx, gy);
        frame.point(f(nx * size[0]), f(ny * size[1]))
    };
    let stops: Vec<(f32, Color)> = stops
        .iter()
        .map(|s| (s.position, color(s.color, opacity)))
        .collect();
    if *kind == GradientKind::Linear {
        return Some(ShapeGradient::linear(at(0.0, 0.5), at(1.0, 0.5), stops));
    }
    let center = at(0.5, 0.5);
    let (right, down) = (at(1.0, 0.5), at(0.5, 1.0));
    let axis = |end: [f32; 2]| [end[0] - center[0], end[1] - center[1]];
    let (a, b) = (axis(right), axis(down));
    let radii = [a[0].hypot(a[1]), b[0].hypot(b[1])];
    if radii.iter().any(|r| *r <= 0.0) {
        return None;
    }
    Some(ShapeGradient::radial(center, radii, stops).rotated(a[1].atan2(a[0]), center))
}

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
            out.push(Item::Layered {
                blur: effects.blur,
                casts: effects.casts,
                items,
            });
        } else {
            out.append(&mut items);
        }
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
            for child in &layer.children {
                self.layer(child, &world, (cx, cy), opacity, &mut items);
            }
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
            for child in &layer.children {
                self.layer(child, &world, origin, opacity, out);
            }
        }
    }

    /// A box casts an upright rectangle's or circle's shadows exactly, spread and inner shadows
    /// included; anything else casts its outer shadows from the pixels it paints.
    fn effects(&mut self, layer: &Layer, frame: &Frame, opacity: f32) -> Effects {
        let mut effects = Effects::default();
        if layer.effects.is_empty() {
            return effects;
        }
        let scale = frame.scale();
        let [x, y, w, h] = bounds_of(layer, frame, 0.0).map(f);
        let radii = match layer.shape {
            document::Shape::Rectangle => Some(layer.corner_radii.map(|r| r * scale)),
            document::Shape::Ellipse if (w - h).abs() < 0.5 => Some([w / 2.0; 4]),
            _ => None,
        }
        .filter(|_| frame.axis_aligned());
        // A box without a fill casts from its children, not from its own shape.
        let filled = radii.filter(|_| !layer.fills.is_empty());
        let mut backdrops = Vec::new();
        for effect in &layer.effects {
            match *effect {
                Effect::LayerBlur(sigma) => {
                    if sigma * scale > MAX_BLUR_SIGMA {
                        self.notes.note("layer blur wider than Rune draws: capped");
                    }
                    effects.blur = sigma * scale;
                }
                Effect::BackgroundBlur(sigma) => match radii {
                    Some(radii) => backdrops.push(Item::Box {
                        rect: [x, y, w, h],
                        radii,
                        shadow: None,
                        knockout: false,
                        backdrop: sigma * scale,
                    }),
                    None => self
                        .notes
                        .note("background blur on a shape that is not a box or circle: not drawn"),
                },
                Effect::DropShadow { shadow, behind } => {
                    let cast = Shadow {
                        x: shadow.offset[0] * scale,
                        y: shadow.offset[1] * scale,
                        blur: shadow.sigma * scale * 2.0,
                        spread: shadow.spread * scale,
                        color: color(shadow.color, opacity),
                        inset: false,
                    };
                    match filled {
                        Some(radii) => effects.under.push(Item::Box {
                            rect: [x, y, w, h],
                            radii,
                            shadow: Some(cast),
                            knockout: !behind,
                            backdrop: 0.0,
                        }),
                        None => {
                            if shadow.spread != 0.0 {
                                self.notes.note(
                                    "shadow spread on a shape that is not a filled box: ignored",
                                );
                            }
                            effects.casts.push(cast);
                        }
                    }
                }
                Effect::InnerShadow(shadow) => match radii {
                    Some(radii) => effects.over.push(Item::Box {
                        rect: [x, y, w, h],
                        radii,
                        shadow: Some(Shadow {
                            x: shadow.offset[0] * scale,
                            y: shadow.offset[1] * scale,
                            blur: shadow.sigma * scale * 2.0,
                            spread: shadow.spread * scale,
                            color: color(shadow.color, opacity),
                            inset: true,
                        }),
                        knockout: false,
                        backdrop: 0.0,
                    }),
                    None => self
                        .notes
                        .note("inner shadow on a shape that is not a box or circle: not drawn"),
                },
            }
        }
        // What is behind the layer is blurred before the layer's shadows fall on it.
        backdrops.append(&mut effects.under);
        effects.under = backdrops;
        effects
    }

    /// A vector's inside stroke: the outline Figma saves for it, twice as wide, kept where the
    /// vector's own outline covers.
    fn masked_stroke(&mut self, layer: &Layer, frame: &Frame, opacity: f32) -> Option<Item> {
        if !strokes_inside_outlines(layer) {
            return None;
        }
        let pad = f64::from(layer.stroke_weight * frame.scale());
        let [x, y, w, h] = bounds_of(layer, frame, pad);
        let local = Frame {
            world: frame.world,
            origin: (frame.origin.0 + x, frame.origin.1 + y),
        };
        let mut content = Shape::new();
        for stroke in &layer.strokes {
            let gradient = gradient_of(stroke, &local, layer.size, opacity);
            for outline in &layer.stroke_outlines {
                let rule = if outline.even_odd {
                    FillRule::EvenOdd
                } else {
                    FillRule::NonZero
                };
                for path in outline_subpaths(&local, outline) {
                    content = match &gradient {
                        Some(g) => content.fill_path_gradient_with(&path, rule, g.clone()),
                        None => content.fill_path_with(
                            &path,
                            rule,
                            color(stroke.representative(), opacity),
                        ),
                    };
                }
            }
        }
        let mask = layer
            .shape_outlines()
            .iter()
            .fold(Shape::new(), |mask, outline| {
                let rule = if outline.even_odd {
                    FillRule::EvenOdd
                } else {
                    FillRule::NonZero
                };
                mask.fill_path_with(&outline_path(&local, outline), rule, WHITE)
            });
        Some(Item::Masked {
            rect: [f(x), f(y), f(w), f(h)],
            content: vec![Item::Run(content)],
            mask,
        })
    }

    fn body(&mut self, layer: &Layer, frame: &Frame, opacity: f32, out: &mut Vec<Item>) {
        let (w, h) = (f(layer.size[0]), f(layer.size[1]));
        let radii = layer.corner_radii;
        let flat_rect = layer.shape == document::Shape::Rectangle && frame.axis_aligned();
        let body = if flat_rect {
            Vec::new()
        } else {
            body_paths(layer, frame)
        };
        let mut run = Shape::new();
        for fill in &layer.fills {
            let gradient = gradient_of(fill, frame, layer.size, opacity);
            if matches!(fill, Fill::Approximate(_)) {
                self.notes.note("pattern or missing image fill: drawn flat");
            }
            if let Some(raster) = rastered(layer, frame, fill, opacity) {
                if !run.is_empty() {
                    out.push(Item::Run(std::mem::take(&mut run)));
                }
                out.push(raster);
                continue;
            }
            if flat_rect {
                let rect = {
                    let [x, y] = frame.point(0.0, 0.0);
                    [x, y, w * frame.scale(), h * frame.scale()]
                };
                let corner = radii.map(|r| r * frame.scale());
                match &gradient {
                    None => {
                        run = std::mem::take(&mut run).rounded_rect_corners(
                            rect,
                            corner,
                            color(fill.representative(), opacity),
                        )
                    }
                    Some(g) => {
                        let path = rect_path(frame, w, h, radii, 0.0);
                        run = std::mem::take(&mut run).fill_path_gradient(&path, g.clone());
                    }
                }
            }
            for (path, rule) in &body {
                run = match &gradient {
                    Some(g) => {
                        std::mem::take(&mut run).fill_path_gradient_with(path, *rule, g.clone())
                    }
                    None => std::mem::take(&mut run).fill_path_with(
                        path,
                        *rule,
                        color(fill.representative(), opacity),
                    ),
                };
            }
        }
        if layer.strokes_from_outlines() {
            // The file's own stroke, as an outline, with its joins, caps, and dashes.
            for stroke in &layer.strokes {
                let gradient = gradient_of(stroke, frame, layer.size, opacity);
                if matches!(stroke, Fill::Approximate(_)) {
                    self.notes
                        .note("stroke paint the document model does not read: drawn flat");
                }
                for outline in &layer.stroke_outlines {
                    let rule = if outline.even_odd {
                        FillRule::EvenOdd
                    } else {
                        FillRule::NonZero
                    };
                    for path in outline_subpaths(frame, outline) {
                        run = match &gradient {
                            Some(g) => std::mem::take(&mut run).fill_path_gradient_with(
                                &path,
                                rule,
                                g.clone(),
                            ),
                            None => std::mem::take(&mut run).fill_path_with(
                                &path,
                                rule,
                                color(stroke.representative(), opacity),
                            ),
                        };
                    }
                }
            }
        } else if layer.stroke_weight > 0.0
            && !layer.strokes.is_empty()
            && !strokes_inside_outlines(layer)
        {
            let grow = match layer.stroke_side {
                document::StrokeSide::Center => 0.0,
                document::StrokeSide::Inside => -layer.stroke_weight / 2.0,
                document::StrokeSide::Outside => layer.stroke_weight / 2.0,
            };
            let paths: Vec<Path> = match layer.shape {
                document::Shape::Rectangle => vec![rect_path(frame, w, h, radii, grow)],
                document::Shape::Ellipse => vec![ellipse_path(frame, w, h, grow)],
                document::Shape::Outlines => {
                    if grow != 0.0 {
                        self.notes.note(
                            "inside/outside stroke on a vector without the file's outline for it: drawn centered on its shape",
                        );
                    }
                    layer
                        .shape_outlines()
                        .iter()
                        .map(|o| outline_path(frame, o))
                        .collect()
                }
                document::Shape::None => Vec::new(),
            };
            let style = StrokeStyle::new()
                .with_cap(LineCap::Butt)
                .with_join(LineJoin::Miter);
            let width = layer.stroke_weight * frame.scale();
            for stroke in &layer.strokes {
                if !matches!(stroke, Fill::Solid(_)) {
                    self.notes
                        .note("gradient or image stroke without the file's outline: drawn flat");
                }
                for path in &paths {
                    run = std::mem::take(&mut run).stroke_path_styled(
                        path,
                        width,
                        &style,
                        color(stroke.representative(), opacity),
                    );
                }
            }
        }
        if !run.is_empty() {
            out.push(Item::Run(run));
        }
    }

    fn text(
        &mut self,
        layer: &Layer,
        t: &document::Text,
        frame: &Frame,
        opacity: f32,
        out: &mut Vec<Item>,
    ) {
        let scale = frame.scale();
        if t.size * scale < 1.0 {
            return;
        }
        if !frame.axis_aligned() {
            self.notes
                .note("text on a rotated or flipped layer: drawn upright");
        }
        let fill = layer
            .fills
            .first()
            .map_or(Rgba([0.0, 0.0, 0.0, 1.0]), Fill::representative);
        let [x, y] = frame.point(0.0, 0.0);
        let width = f(layer.size[0]) * scale;
        // No line height, or a percentage, is of the font's own: 100 is Figma's automatic one.
        let line_height = match t.line_height {
            Some(LineHeight::Pixels(h)) => h,
            Some(LineHeight::OfFont(p)) => t.size * natural_line_height() * p / 100.0,
            None => t.size * natural_line_height(),
        };
        let wrap = f(layer.size[1]) > line_height * 1.5;
        out.push(Item::Text {
            at: [x, y],
            width,
            wrap,
            align: t.align,
            style: TextStyle {
                line_height: line_height * scale,
                tracking: t.letter_spacing * scale,
                ..TextStyle::new(t.size * scale, t.weight)
            },
            color: color(fill, opacity),
            characters: t.characters.clone(),
        });
    }
}

/// Whether the layer's shape has a closed subpath, so an inside has something to clip to; an open
/// vector has none, and its alignment means nothing.
fn encloses_area(layer: &Layer) -> bool {
    layer
        .shape_outlines()
        .iter()
        .any(|outline| outline.commands.contains(&PathCommand::Close))
}

/// Whether a layer's strokes are the outlines Figma saves for an inside stroke, which are twice as
/// wide and meant to be cut to the layer's own outline.
fn strokes_inside_outlines(layer: &Layer) -> bool {
    layer.shape == document::Shape::Outlines
        && layer.stroke_side == document::StrokeSide::Inside
        && !layer.stroke_outlines.is_empty()
        && encloses_area(layer)
        && !layer.strokes.is_empty()
}

fn items_to_els(items: &[Item], size: (f32, f32)) -> Vec<El> {
    items
        .iter()
        .map(|item| match item {
            Item::Run(shape) => canvas(shape.clone()).absolute(0.0, 0.0),
            Item::Text {
                at,
                width,
                wrap,
                align,
                style,
                color,
                characters,
            } => {
                let t = text(characters.as_str())
                    .font(*style)
                    .color(*color)
                    .w(*width);
                let t = match align {
                    TextAlign::Left => t.align(Align::Start),
                    TextAlign::Center => t.align(Align::Center),
                    TextAlign::Right => t.align(Align::End),
                };
                (if *wrap { t.wrap() } else { t }).absolute(at[0], at[1])
            }
            Item::Masked {
                rect,
                content,
                mask,
            } => el()
                .absolute(rect[0], rect[1])
                .size(rect[2], rect[3])
                // A layer opacity below one draws the subtree on a layer of its own, which the
                // mask's blend takes as its backdrop; without one, `DstIn` clears the window.
                .layer_opacity(0.9999)
                .children(items_to_els(content, (rect[2], rect[3])))
                .child(
                    canvas(mask.clone())
                        .size(rect[2], rect[3])
                        .absolute(0.0, 0.0)
                        .blend_mode(BlendMode::DstIn),
                ),
            Item::Raster {
                size: [w, h],
                pixels,
            } => el().absolute(0.0, 0.0).size(*w, *h).pixels(pixels),
            Item::Box {
                rect,
                radii,
                shadow,
                knockout,
                backdrop,
            } => {
                let mut boxed = el()
                    .absolute(rect[0], rect[1])
                    .size(rect[2], rect[3])
                    .corners(*radii);
                if let Some(shadow) = shadow {
                    boxed = boxed.box_shadow(*shadow);
                }
                if *knockout {
                    boxed = boxed.shadow_outside();
                }
                if *backdrop > 0.0 {
                    boxed = boxed.backdrop_blur(*backdrop);
                }
                boxed
            }
            Item::Layered { blur, casts, items } => {
                let mut layered = el()
                    .absolute(0.0, 0.0)
                    .size(size.0, size.1)
                    .blur(*blur)
                    .children(items_to_els(items, size));
                for cast in casts {
                    layered = layered.drop_shadow(cast.x, cast.y, cast.blur, cast.color);
                }
                layered
            }
            Item::Clip { rect, radii, items } => el()
                .absolute(rect[0], rect[1])
                .size(rect[2], rect[3])
                .clip_corners(*radii)
                .children(items_to_els(items, (rect[2], rect[3]))),
        })
        .collect()
}

fn view(s: &State, _: &mut Cx<State>) -> El {
    el().size(s.size.0, s.size.1)
        .children(items_to_els(&s.items, s.size))
}

/// The page, read before the window starts: `AppSpec` takes a plain function to make the state.
static LOADED: Mutex<Option<State>> = Mutex::new(None);

fn init() -> State {
    LOADED
        .lock()
        .expect("no other thread holds it")
        .take()
        .expect("one window")
}

fn load() -> Result<State, String> {
    let path = env::var("SPIKE_FIG").map_err(|_| "set SPIKE_FIG to a .fig file".to_owned())?;
    let page: usize = env::var("SPIKE_PAGE")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(0);
    let bytes = fs::read(&path).map_err(|e| format!("{path}: {e}"))?;
    let mut doc = Document::open(bytes).map_err(|e| e.to_string())?;
    doc.load_page(page).map_err(|e| e.to_string())?;
    let layers = &doc.pages.get(page).ok_or("no such page")?.layers;
    let root = layers.first().ok_or("the page has no layers")?;
    let (ox, oy) = root.transform.apply(0.0, 0.0);
    let mut notes = Notes::default();
    let mut items = Vec::new();
    // The root is drawn in its own box, as the export draws it, without its place on the page.
    let page_to_picture = Affine {
        tx: -ox,
        ty: -oy,
        ..Affine::IDENTITY
    };
    Builder { notes: &mut notes }.layer(root, &page_to_picture, (0.0, 0.0), 1.0, &mut items);
    eprintln!(
        "picture {}x{} from {:?} on page {:?}",
        root.size[0], root.size[1], root.name, doc.pages[page].name
    );
    for (cause, count) in &notes.0 {
        eprintln!("  {count:>5}  {cause}");
    }
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a picture is a few thousand pixels"
    )]
    Ok(State {
        size: (root.size[0] as f32, root.size[1] as f32),
        items,
    })
}

fn main() -> ExitCode {
    let state = match load() {
        Ok(state) => state,
        Err(message) => {
            eprintln!("rune-spike: {message}");
            return ExitCode::FAILURE;
        }
    };
    let size = state.size;
    *LOADED.lock().expect("no other thread holds it") = Some(state);
    rune::run(AppSpec {
        fonts: &[INTER],
        ..AppSpec::new("Rune spike", size, init, view)
    });
    ExitCode::SUCCESS
}
