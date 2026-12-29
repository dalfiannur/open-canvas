//! Layers' own geometry, placed in the coordinates of the run that draws them.

use open_pencil_native_model::document::{
    Affine, Layer, Outline, PathCommand, Shape as Body, StrokeSide,
};
use rune::{FillRule, Path};

/// A layer's own space to the coordinates of the run it draws into.
pub(super) struct Frame {
    pub(super) world: Affine,
    /// The page position of the nearest clip's corner; run coordinates are page minus this.
    pub(super) origin: (f64, f64),
}

impl Frame {
    pub(super) fn point(&self, x: f32, y: f32) -> [f32; 2] {
        let (px, py) = self.world.apply(f64::from(x), f64::from(y));
        [f(px - self.origin.0), f(py - self.origin.1)]
    }

    /// The frame a layer's saved outlines are placed in: stretched to the size the layer has.
    pub(super) fn shaped(&self, layer: &Layer) -> Self {
        let [x, y] = layer.outline_scale();
        let world = self.world;
        Self {
            world: Affine {
                a: world.a * x,
                b: world.b * x,
                c: world.c * y,
                d: world.d * y,
                ..world
            },
            origin: self.origin,
        }
    }

    pub(super) fn scale(&self) -> f32 {
        f(self.world.a.hypot(self.world.b))
    }

    pub(super) fn axis_aligned(&self) -> bool {
        self.world.b.abs() < 1e-9
            && self.world.c.abs() < 1e-9
            && self.world.a > 0.0
            && self.world.d > 0.0
    }
}

#[expect(clippy::cast_possible_truncation, reason = "Rune draws in f32")]
pub(super) fn f(v: f64) -> f32 {
    v as f32
}

pub(super) const KAPPA: f32 = 0.552_284_8;

pub(super) fn rect_path(frame: &Frame, w: f32, h: f32, radii: [f32; 4], grow: f32) -> Path {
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

pub(super) fn ellipse_path(frame: &Frame, w: f32, h: f32, grow: f32) -> Path {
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
pub(super) fn outline_subpaths(frame: &Frame, outline: &Outline) -> Vec<Path> {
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

pub(super) fn outline_path(frame: &Frame, outline: &Outline) -> Path {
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
pub(super) fn body_paths(layer: &Layer, frame: &Frame) -> Vec<(Path, FillRule)> {
    let (w, h) = (f(layer.size[0]), f(layer.size[1]));
    match layer.body() {
        Body::Rectangle => vec![(
            rect_path(frame, w, h, layer.corner_radii, 0.0),
            FillRule::NonZero,
        )],
        Body::Ellipse => vec![(ellipse_path(frame, w, h, 0.0), FillRule::NonZero)],
        Body::Outlines => layer
            .shape_outlines()
            .iter()
            .map(|outline| {
                let rule = if outline.even_odd {
                    FillRule::EvenOdd
                } else {
                    FillRule::NonZero
                };
                (outline_path(&frame.shaped(layer), outline), rule)
            })
            .collect(),
        Body::None => Vec::new(),
    }
}

/// The box of a layer in run coordinates, grown by `pad` on every side.
pub(super) fn bounds_of(layer: &Layer, frame: &Frame, pad: f64) -> [f64; 4] {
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

/// Whether the layer's shape has a closed subpath, so an inside has something to clip to; an open
/// vector has none, and its alignment means nothing.
pub(super) fn encloses_area(layer: &Layer) -> bool {
    layer
        .shape_outlines()
        .iter()
        .any(|outline| outline.commands.contains(&PathCommand::Close))
}

/// Whether a layer's strokes are the outlines Figma saves for an inside stroke, which are twice as
/// wide and meant to be cut to the layer's own outline.
pub(super) fn strokes_inside_outlines(layer: &Layer) -> bool {
    layer.shape == Body::Outlines
        && !layer.reshaped()
        && layer.stroke_side == StrokeSide::Inside
        && !layer.stroke_outlines.is_empty()
        && encloses_area(layer)
        && !layer.strokes.is_empty()
}
