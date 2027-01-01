//! Boolean operations: the outline a union, subtraction, intersection, or exclusion of layers
//! has, computed from them with their curves kept, as Figma shows it.

use kurbo::{BezPath, Cap, Join, PathEl, Point, Shape as _, Stroke, StrokeOpts};
use linesweeper::{BinaryOp, FillRule, binary_op};
use open_pencil_fig::model::{BooleanOperation as Filed, NodeChange};

use crate::document::{Affine, Layer, Outline, PathCommand, Shape, StrokeSide};

/// How far a curve made of arcs or a stroke may stray from the true one.
const TOLERANCE: f64 = 0.01;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BooleanOp {
    Union,
    /// The bottom layer less all above it.
    Subtract,
    Intersect,
    /// What an odd number of the layers covers.
    Exclude,
}

impl BooleanOp {
    pub const ALL: [Self; 4] = [Self::Union, Self::Subtract, Self::Intersect, Self::Exclude];

    pub(crate) fn read(fields: &NodeChange) -> Self {
        match fields.boolean_operation() {
            Some(Filed::Subtract) => Self::Subtract,
            Some(Filed::Intersect) => Self::Intersect,
            Some(Filed::Xor) => Self::Exclude,
            Some(Filed::Union | Filed::Unlisted(_)) | None => Self::Union,
        }
    }

    #[must_use]
    pub fn label(self) -> &'static str {
        match self {
            Self::Union => "Union",
            Self::Subtract => "Subtract",
            Self::Intersect => "Intersect",
            Self::Exclude => "Exclude",
        }
    }

    /// The member of a `.fig` file's `booleanOperation`.
    pub(crate) fn filed(self) -> &'static str {
        match self {
            Self::Union => "UNION",
            Self::Subtract => "SUBTRACT",
            Self::Intersect => "INTERSECT",
            Self::Exclude => "XOR",
        }
    }

    fn pair(self) -> BinaryOp {
        match self {
            Self::Union => BinaryOp::Union,
            Self::Subtract => BinaryOp::Difference,
            Self::Intersect => BinaryOp::Intersection,
            Self::Exclude => BinaryOp::Xor,
        }
    }
}

/// Makes a boolean operation's outline that of the layers it holds. Its own stroke outlines
/// no longer fit. Left as it is where the outline cannot be computed.
pub(crate) fn refresh(layer: &mut Layer) {
    let Some(op) = layer.boolean else {
        return;
    };
    let Some(path) = combined(op, &layer.children) else {
        return;
    };
    layer.outlines = vec![outline(&path)];
    layer.stroke_outlines.clear();
    layer.network_outlines.clear();
    layer.shape = Shape::Outlines;
    layer.drawn = layer.size;
}

/// [`refresh`] for every boolean operation among `layers`, the innermost first.
pub(crate) fn refresh_all(layers: &mut [Layer]) {
    for layer in layers {
        refresh_all(&mut layer.children);
        refresh(layer);
    }
}

/// Whether a boolean operation holds the layer `id`, at any depth.
pub(crate) fn holds(layers: &[Layer], id: u32) -> bool {
    fn walk(layers: &[Layer], id: u32, inside: bool) -> Option<bool> {
        layers.iter().find_map(|layer| {
            if layer.id == id {
                Some(inside)
            } else {
                walk(&layer.children, id, inside || layer.boolean.is_some())
            }
        })
    }
    walk(layers, id, false) == Some(true)
}

/// The box the result of a boolean operation covers in its own space, as its corner and size;
/// none where nothing is left of it.
pub(crate) fn bounds(layer: &Layer) -> Option<([f64; 2], [f64; 2])> {
    let path = combined(layer.boolean?, &layer.children)?;
    if path.elements().is_empty() {
        return None;
    }
    let found = path.bounding_box();
    Some(([found.x0, found.y0], [found.width(), found.height()]))
}

/// The layers put through `op`, the bottom one first, in their parent's space. None where an
/// operation cannot be computed.
pub(crate) fn combined(op: BooleanOp, layers: &[Layer]) -> Option<BezPath> {
    let mut operands = layers
        .iter()
        .filter(|layer| layer.visible)
        .filter_map(placed);
    let Some(mut result) = operands.next() else {
        return Some(BezPath::new());
    };
    for operand in operands {
        result = pair(&result, &operand, FillRule::EvenOdd, op.pair())?;
    }
    Some(result)
}

/// The band a stroke of `width` along `line` covers, as contours an even-odd fill covers.
pub(crate) fn band(line: &BezPath, width: f64) -> Option<BezPath> {
    let style = Stroke::new(width)
        .with_caps(Cap::Butt)
        .with_join(Join::Miter);
    let found = kurbo::stroke(line.iter(), &style, &StrokeOpts::default(), TOLERANCE);
    pair(&found, &BezPath::new(), FillRule::NonZero, BinaryOp::Union)
}

/// `band` with what lies inside `area` cut from it, as an outside stroke.
pub(crate) fn outside(band: &BezPath, area: &BezPath) -> Option<BezPath> {
    pair(band, area, FillRule::EvenOdd, BinaryOp::Difference)
}

/// Two paths put through an operation, as contours an even-odd fill covers.
fn pair(a: &BezPath, b: &BezPath, rule: FillRule, op: BinaryOp) -> Option<BezPath> {
    let contours = binary_op(&closed(a), &closed(b), rule, op).ok()?;
    Some(
        contours
            .contours()
            .flat_map(|contour| contour.path.elements().iter().copied())
            .collect(),
    )
}

/// The path with each of its runs closed on the point it starts at. A fill closes a run left
/// open, and a curve made of arcs can end a rounding away from where it began, which the sweep
/// takes for open.
fn closed(path: &BezPath) -> BezPath {
    let mut found = BezPath::new();
    let (mut start, mut open) = (Point::ZERO, false);
    for &element in path.elements() {
        match element {
            PathEl::MoveTo(to) => {
                if open {
                    found.close_path();
                }
                (start, open) = (to, true);
                found.push(element);
            }
            PathEl::LineTo(to) => found.line_to(snapped(to, start)),
            PathEl::QuadTo(control, to) => found.quad_to(control, snapped(to, start)),
            PathEl::CurveTo(first, second, to) => {
                found.curve_to(first, second, snapped(to, start));
            }
            PathEl::ClosePath => {
                open = false;
                found.push(element);
            }
        }
    }
    if open {
        found.close_path();
    }
    found
}

fn snapped(point: Point, to: Point) -> Point {
    if point.distance(to) < 1e-6 { to } else { point }
}

/// What a layer covers, in its parent's space; none for a layer with no outline, as a text.
fn placed(layer: &Layer) -> Option<BezPath> {
    let mut path = own(layer)?;
    let Affine { a, b, c, d, tx, ty } = layer.transform;
    path.apply_affine(kurbo::Affine::new([a, b, c, d, tx, ty]));
    Some(path)
}

/// An outline's commands as a path, its points scaled.
pub(crate) fn path_of(outline: &Outline, [x, y]: [f64; 2]) -> BezPath {
    let point = |[at_x, at_y]: [f32; 2]| Point::new(f64::from(at_x) * x, f64::from(at_y) * y);
    let mut path = BezPath::new();
    for command in &outline.commands {
        match *command {
            PathCommand::Move(to) => path.move_to(point(to)),
            PathCommand::Line(to) => path.line_to(point(to)),
            PathCommand::Cubic(first, second, to) => {
                path.curve_to(point(first), point(second), point(to));
            }
            // A glyph's commands open with a close, which a path cannot.
            PathCommand::Close if path.elements().is_empty() => {}
            PathCommand::Close => path.close_path(),
        }
    }
    path
}

/// What a layer covers in its own space, as Figma takes an operand: the area of its shape
/// where it is filled, and that of its stroke where it has one.
fn own(layer: &Layer) -> Option<BezPath> {
    if let Some(op) = layer.boolean {
        return combined(op, &layer.children);
    }
    if layer.fits_children {
        return combined(BooleanOp::Union, &layer.children);
    }
    let area = area(layer)?;
    if layer.strokes.is_empty() || layer.stroke_weight <= 0.0 {
        return Some(area);
    }
    let stroke = stroke_area(layer, &area)?;
    if layer.fills.is_empty() {
        return Some(stroke);
    }
    pair(&area, &stroke, FillRule::EvenOdd, BinaryOp::Union)
}

/// The area inside a layer's shape; none for a layer with no shape, as a text.
pub(crate) fn area(layer: &Layer) -> Option<BezPath> {
    let [width, height] = layer.size;
    let path = match layer.body() {
        Shape::None => return None,
        // A line encloses nothing.
        _ if layer.kind == "Line" => BezPath::new(),
        Shape::Rectangle => {
            let [top_left, top_right, bottom_right, bottom_left] =
                layer.corner_radii.map(f64::from);
            kurbo::RoundedRect::new(
                0.0,
                0.0,
                width,
                height,
                (top_left, top_right, bottom_right, bottom_left),
            )
            .to_path(TOLERANCE)
        }
        Shape::Ellipse => kurbo::Ellipse::new(
            (width / 2.0, height / 2.0),
            (width / 2.0, height / 2.0),
            0.0,
        )
        .to_path(TOLERANCE),
        Shape::Outlines => return shaped(layer, layer.shape_outlines()),
    };
    Some(path)
}

/// The area a layer's stroke covers: that of the outlines Figma saved for it, or that of a
/// stroke of its weight along its shape where it saved none that still fit.
fn stroke_area(layer: &Layer, area: &BezPath) -> Option<BezPath> {
    let saved = !layer.stroke_outlines.is_empty() && !layer.reshaped();
    let side = layer.stroke_side;
    let stroke = if saved {
        shaped(layer, &layer.stroke_outlines)?
    } else {
        let weight = f64::from(layer.stroke_weight);
        // An inner or outer stroke is one twice as wide, cut to that side of the shape.
        let width = if side == StrokeSide::Center || area.elements().is_empty() {
            weight
        } else {
            weight * 2.0
        };
        let line = if layer.kind == "Line" {
            let mut line = BezPath::new();
            line.move_to((0.0, 0.0));
            line.line_to((layer.size[0], 0.0));
            line
        } else {
            area.clone()
        };
        band(&line, width)?
    };
    if area.elements().is_empty() {
        return Some(stroke);
    }
    // Figma saves an inside stroke twice as wide too, to be cut to the shape.
    match side {
        StrokeSide::Inside => pair(&stroke, area, FillRule::EvenOdd, BinaryOp::Intersection),
        StrokeSide::Outside if !saved => {
            pair(&stroke, area, FillRule::EvenOdd, BinaryOp::Difference)
        }
        StrokeSide::Center | StrokeSide::Outside => Some(stroke),
    }
}

/// A layer's saved outlines at the size it has, as [`covered`] joins them.
fn shaped(layer: &Layer, outlines: &[Outline]) -> Option<BezPath> {
    covered(outlines, layer.outline_scale())
}

/// Outlines, each filled by its own rule, made one path an even-odd fill covers; none for no
/// outlines.
pub(crate) fn covered(outlines: &[Outline], scale: [f64; 2]) -> Option<BezPath> {
    let mut result: Option<BezPath> = None;
    for outline in outlines {
        let path = path_of(outline, scale);
        if path.elements().is_empty() {
            continue;
        }
        let rule = if outline.even_odd {
            FillRule::EvenOdd
        } else {
            FillRule::NonZero
        };
        let simple = pair(&path, &BezPath::new(), rule, BinaryOp::Union)?;
        result = Some(match result {
            None => simple,
            Some(held) => pair(&held, &simple, FillRule::EvenOdd, BinaryOp::Union)?,
        });
    }
    result
}

#[expect(clippy::cast_possible_truncation, reason = "outlines are held in f32")]
pub(crate) fn outline(path: &BezPath) -> Outline {
    let point = |at: Point| [at.x as f32, at.y as f32];
    let mut from = Point::ZERO;
    let commands = path
        .elements()
        .iter()
        .map(|&element| match element {
            PathEl::MoveTo(to) => {
                from = to;
                PathCommand::Move(point(to))
            }
            PathEl::LineTo(to) => {
                from = to;
                PathCommand::Line(point(to))
            }
            PathEl::QuadTo(control, to) => {
                let cubic = kurbo::QuadBez::new(from, control, to).raise();
                from = to;
                PathCommand::Cubic(point(cubic.p1), point(cubic.p2), point(to))
            }
            PathEl::CurveTo(first, second, to) => {
                from = to;
                PathCommand::Cubic(point(first), point(second), point(to))
            }
            PathEl::ClosePath => PathCommand::Close,
        })
        .collect();
    Outline {
        commands,
        even_odd: true,
    }
}
