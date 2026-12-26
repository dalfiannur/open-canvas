//! Draws a page: every layer's body tessellated by lyon into egui meshes, its text laid out by
//! egui, and the selection's outline on top.

use eframe::egui::{
    self, Align, Color32, Mesh, Painter, Pos2, Rect, Shape, Stroke, StrokeKind, Vec2,
    epaint::{TextShape, Vertex, WHITE_UV},
    text::LayoutJob,
};
use lyon_tessellation::{
    BuffersBuilder, FillOptions, FillRule, FillTessellator, FillVertex, StrokeOptions,
    StrokeTessellator, StrokeVertex, VertexBuffers,
    math::{Box2D, Point, Transform, point},
    path::{Path, Winding, builder::BorderRadii},
};

use crate::document::{
    Affine, Fill, Layer, Outline, Page, PathCommand, Rgba, Shape as Body, Stop, StrokeSide,
};

/// Screen pixels at tessellation: curves flatten to within a quarter of one.
const TOLERANCE: f32 = 0.25;
/// A layer smaller than this on screen, in both directions, is not worth drawing.
const MIN_PIXELS: f32 = 0.4;

/// Where the page sits in the canvas widget: `screen = origin + pan + zoom · page`.
#[derive(Debug, Clone, Copy)]
pub struct View {
    pub pan: Vec2,
    pub zoom: f32,
}

impl Default for View {
    fn default() -> Self {
        Self {
            pan: Vec2::new(40.0, 40.0),
            zoom: 1.0,
        }
    }
}

impl View {
    #[must_use]
    pub fn screen_transform(self, origin: Pos2) -> Affine {
        let zoom = f64::from(self.zoom);
        Affine {
            a: zoom,
            b: 0.0,
            c: 0.0,
            d: zoom,
            tx: f64::from(origin.x + self.pan.x),
            ty: f64::from(origin.y + self.pan.y),
        }
    }

    /// Zooms by `factor` keeping the page point under `anchor` where it is.
    pub fn zoom_at(&mut self, origin: Pos2, anchor: Pos2, factor: f32) {
        let zoom = (self.zoom * factor).clamp(0.01, 256.0);
        let factor = zoom / self.zoom;
        let from_origin = anchor - origin;
        self.pan = from_origin - (from_origin - self.pan) * factor;
        self.zoom = zoom;
    }
}

fn color32(c: Rgba, opacity: f32) -> Color32 {
    let [r, g, b, a] = c.0;
    Color32::from_rgba_unmultiplied(to_byte(r), to_byte(g), to_byte(b), to_byte(a * opacity))
}

fn to_byte(v: f32) -> u8 {
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "clamped to 0..=255"
    )]
    {
        (v.clamp(0.0, 1.0) * 255.0).round() as u8
    }
}

fn transform(world: &Affine) -> Transform {
    #[expect(clippy::cast_possible_truncation, reason = "tessellation runs in f32")]
    Transform::new(
        world.a as f32,
        world.b as f32,
        world.c as f32,
        world.d as f32,
        world.tx as f32,
        world.ty as f32,
    )
}

fn lerp_stops(stops: &[Stop], t: f32) -> Rgba {
    let (Some(first), Some(last)) = (stops.first(), stops.last()) else {
        return Rgba([0.0; 4]);
    };
    if t <= first.position {
        return first.color;
    }
    if t >= last.position {
        return last.color;
    }
    for pair in stops.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        if t <= b.position {
            let span = (b.position - a.position).max(f32::EPSILON);
            let k = (t - a.position) / span;
            let mix = |i: usize| a.color.0[i] + (b.color.0[i] - a.color.0[i]) * k;
            return Rgba([mix(0), mix(1), mix(2), mix(3)]);
        }
    }
    last.color
}

/// What paints a mesh vertex from its screen position.
enum Paint {
    Flat(Color32),
    Linear {
        stops: Vec<Stop>,
        /// Screen to the gradient's space.
        to_gradient: Affine,
        opacity: f32,
    },
}

impl Paint {
    fn at(&self, p: Point) -> Color32 {
        match self {
            Self::Flat(color) => *color,
            Self::Linear {
                stops,
                to_gradient,
                opacity,
            } => {
                let (x, _) = to_gradient.apply(f64::from(p.x), f64::from(p.y));
                #[expect(clippy::cast_possible_truncation, reason = "a position in 0..=1")]
                color32(lerp_stops(stops, x as f32), *opacity)
            }
        }
    }
}

fn paint_for(fill: &Fill, layer: &Layer, world: &Affine, opacity: f32) -> Paint {
    match fill {
        Fill::Linear { stops, to_gradient } => {
            let [w, h] = layer.size;
            let normalize = Affine {
                a: 1.0 / w.max(1.0),
                b: 0.0,
                c: 0.0,
                d: 1.0 / h.max(1.0),
                tx: 0.0,
                ty: 0.0,
            };
            match world.inverse() {
                Some(screen_to_layer) => Paint::Linear {
                    stops: stops.clone(),
                    to_gradient: to_gradient.then_after(&normalize.then_after(&screen_to_layer)),
                    opacity,
                },
                None => Paint::Flat(color32(fill.representative(), opacity)),
            }
        }
        other => Paint::Flat(color32(other.representative(), opacity)),
    }
}

struct Tessellated {
    buffers: VertexBuffers<Vertex, u32>,
}

impl Tessellated {
    fn into_shape(self) -> Option<Shape> {
        if self.buffers.indices.is_empty() {
            return None;
        }
        Some(Shape::mesh(Mesh {
            vertices: self.buffers.vertices,
            indices: self.buffers.indices,
            ..Mesh::default()
        }))
    }
}

fn fill_mesh(path: &Path, rule: FillRule, paint: &Paint) -> Option<Shape> {
    let mut buffers = VertexBuffers::new();
    FillTessellator::new()
        .tessellate_path(
            path,
            &FillOptions::tolerance(TOLERANCE).with_fill_rule(rule),
            &mut BuffersBuilder::new(&mut buffers, |v: FillVertex| {
                let p = v.position();
                Vertex {
                    pos: Pos2::new(p.x, p.y),
                    uv: WHITE_UV,
                    color: paint.at(p),
                }
            }),
        )
        .ok()?;
    Tessellated { buffers }.into_shape()
}

fn stroke_mesh(path: &Path, width: f32, paint: &Paint) -> Option<Shape> {
    let mut buffers = VertexBuffers::new();
    StrokeTessellator::new()
        .tessellate_path(
            path,
            &StrokeOptions::tolerance(TOLERANCE).with_line_width(width),
            &mut BuffersBuilder::new(&mut buffers, |v: StrokeVertex| {
                let p = v.position();
                Vertex {
                    pos: Pos2::new(p.x, p.y),
                    uv: WHITE_UV,
                    color: paint.at(p),
                }
            }),
        )
        .ok()?;
    Tessellated { buffers }.into_shape()
}

/// A rectangle's outline in the layer's own space, its corners rounded and clamped so they fit.
fn rect_path(w: f32, h: f32, radii: [f32; 4], grow: f32) -> Path {
    let limit = (w.min(h) / 2.0 + grow).max(0.0);
    let corner = |r: f32| (r + grow).clamp(0.0, limit);
    let mut builder = Path::builder();
    builder.add_rounded_rectangle(
        &Box2D::new(point(-grow, -grow), point(w + grow, h + grow)),
        &BorderRadii {
            top_left: corner(radii[0]),
            top_right: corner(radii[1]),
            bottom_right: corner(radii[2]),
            bottom_left: corner(radii[3]),
        },
        Winding::Positive,
    );
    builder.build()
}

fn ellipse_path(w: f32, h: f32, grow: f32) -> Path {
    let mut builder = Path::builder();
    builder.add_ellipse(
        point(w / 2.0, h / 2.0),
        lyon_tessellation::math::vector((w / 2.0 + grow).max(0.0), (h / 2.0 + grow).max(0.0)),
        lyon_tessellation::math::Angle::zero(),
        Winding::Positive,
    );
    builder.build()
}

fn outline_path(outline: &Outline) -> Path {
    let mut builder = Path::builder();
    let mut open = false;
    for command in &outline.commands {
        match *command {
            PathCommand::Move([x, y]) => {
                if open {
                    builder.end(false);
                }
                builder.begin(point(x, y));
                open = true;
            }
            PathCommand::Line([x, y]) => {
                if !open {
                    builder.begin(point(x, y));
                    open = true;
                } else {
                    builder.line_to(point(x, y));
                }
            }
            PathCommand::Cubic(a, b, c) => {
                if open {
                    builder.cubic_bezier_to(
                        point(a[0], a[1]),
                        point(b[0], b[1]),
                        point(c[0], c[1]),
                    );
                }
            }
            PathCommand::Close => {
                if open {
                    builder.end(true);
                    open = false;
                }
            }
        }
    }
    if open {
        builder.end(false);
    }
    builder.build()
}

/// How many screen pixels one unit of the layer's space spans along its x axis.
fn scale_of(world: &Affine) -> f32 {
    #[expect(clippy::cast_possible_truncation, reason = "a scale in screen pixels")]
    {
        world.a.hypot(world.b) as f32
    }
}

/// The screen rectangle that holds a layer's box.
fn screen_bounds(layer: &Layer, world: &Affine) -> Rect {
    let [w, h] = layer.size;
    let corners = [(0.0, 0.0), (w, 0.0), (w, h), (0.0, h)].map(|(x, y)| {
        let (sx, sy) = world.apply(x, y);
        #[expect(clippy::cast_possible_truncation, reason = "screen coordinates")]
        Pos2::new(sx as f32, sy as f32)
    });
    Rect::from_points(&corners)
}

/// Draws one page into `painter`, whose clip rect is the visible canvas.
pub fn paint_page(painter: &Painter, page: &Page, to_screen: &Affine) {
    for layer in &page.layers {
        paint_layer(painter, layer, to_screen, 1.0);
    }
}

fn paint_layer(painter: &Painter, layer: &Layer, parent: &Affine, inherited: f32) {
    if !layer.visible {
        return;
    }
    let world = parent.then_after(&layer.transform);
    let bounds = screen_bounds(layer, &world);
    let opacity = inherited * layer.opacity;
    let visible = painter.clip_rect();
    let has_body = layer.shape != Body::None || layer.text.is_some();
    // A container's children may extend past its box, so only a layer with no children is
    // dropped by its own bounds.
    if layer.children.is_empty()
        && !bounds
            .expand(layer.stroke_weight * scale_of(&world))
            .intersects(visible)
    {
        return;
    }
    if layer.children.is_empty() && bounds.width() < MIN_PIXELS && bounds.height() < MIN_PIXELS {
        return;
    }
    if has_body && opacity > 0.0 {
        paint_body(painter, layer, &world, opacity);
    }
    if layer.children.is_empty() {
        return;
    }
    let clipped;
    let inner = if layer.clips {
        clipped = painter.with_clip_rect(bounds.intersect(visible));
        &clipped
    } else {
        painter
    };
    for child in &layer.children {
        paint_layer(inner, child, &world, opacity);
    }
}

fn paint_body(painter: &Painter, layer: &Layer, world: &Affine, opacity: f32) {
    #[expect(clippy::cast_possible_truncation, reason = "tessellation runs in f32")]
    let (w, h) = (layer.size[0] as f32, layer.size[1] as f32);
    let to_screen = transform(world);
    let scale = scale_of(world);
    let [tl, tr, br, bl] = layer.corner_radii;

    let body = match layer.shape {
        Body::None => None,
        Body::Rectangle => Some((rect_path(w, h, [tl, tr, br, bl], 0.0), FillRule::NonZero)),
        Body::Ellipse => Some((ellipse_path(w, h, 0.0), FillRule::NonZero)),
        Body::Outlines => None,
    };
    let mut shapes = Vec::new();
    if let Some((path, rule)) = &body {
        let path = path.clone().transformed(&to_screen);
        for fill in &layer.fills {
            shapes.extend(fill_mesh(
                &path,
                *rule,
                &paint_for(fill, layer, world, opacity),
            ));
        }
    }
    if layer.shape == Body::Outlines {
        for outline in &layer.outlines {
            let path = outline_path(outline).transformed(&to_screen);
            let rule = if outline.even_odd {
                FillRule::EvenOdd
            } else {
                FillRule::NonZero
            };
            for fill in &layer.fills {
                shapes.extend(fill_mesh(
                    &path,
                    rule,
                    &paint_for(fill, layer, world, opacity),
                ));
            }
        }
    }
    if layer.stroke_weight > 0.0 && !layer.strokes.is_empty() {
        let grow = match layer.stroke_side {
            StrokeSide::Center => 0.0,
            StrokeSide::Inside => -layer.stroke_weight / 2.0,
            StrokeSide::Outside => layer.stroke_weight / 2.0,
        };
        let stroke_path = match layer.shape {
            Body::Rectangle => Some(rect_path(w, h, [tl, tr, br, bl], grow)),
            Body::Ellipse => Some(ellipse_path(w, h, grow)),
            Body::Outlines | Body::None => None,
        }
        .map(|path| path.transformed(&to_screen));
        for stroke in &layer.strokes {
            let paint = paint_for(stroke, layer, world, opacity);
            if let Some(path) = &stroke_path {
                shapes.extend(stroke_mesh(path, layer.stroke_weight * scale, &paint));
            } else if layer.shape == Body::Outlines {
                for outline in &layer.outlines {
                    let path = outline_path(outline).transformed(&to_screen);
                    shapes.extend(stroke_mesh(&path, layer.stroke_weight * scale, &paint));
                }
            }
        }
    }
    painter.extend(shapes);

    if let Some(text) = &layer.text {
        paint_text(painter, layer, text, world, opacity, scale);
    }
}

fn paint_text(
    painter: &Painter,
    layer: &Layer,
    text: &crate::document::Text,
    world: &Affine,
    opacity: f32,
    scale: f32,
) {
    let color = layer.fills.first().map_or(Color32::BLACK, |fill| {
        color32(fill.representative(), opacity)
    });
    let size = text.size * scale;
    if size < 2.0 {
        // Too small to read: a bar the width of the text stands for it.
        return;
    }
    #[expect(clippy::cast_possible_truncation, reason = "layout runs in f32")]
    let width = layer.size[0] as f32 * scale;
    let (anchor_x, align) = match text.align {
        crate::document::Align::Left => (0.0, Align::LEFT),
        crate::document::Align::Center => (layer.size[0] / 2.0, Align::Center),
        crate::document::Align::Right => (layer.size[0], Align::RIGHT),
    };
    let mut job = LayoutJob::simple(
        text.characters.clone(),
        egui::FontId::proportional(size),
        color,
        width.max(size),
    );
    job.halign = align;
    let galley = painter.layout_job(job);
    let (x, y) = world.apply(anchor_x, 0.0);
    #[expect(clippy::cast_possible_truncation, reason = "screen coordinates")]
    let pos = Pos2::new(x as f32, y as f32);
    #[expect(clippy::cast_possible_truncation, reason = "an angle")]
    let angle = world.b.atan2(world.a) as f32;
    painter.add(TextShape::new(pos, galley, color).with_angle(angle));
}

/// Outlines a layer's box in the selection color, with a handle on each corner.
pub fn paint_selection(painter: &Painter, layer: &Layer, world: &Affine, color: Color32) {
    let [w, h] = layer.size;
    let corners = [(0.0, 0.0), (w, 0.0), (w, h), (0.0, h)].map(|(x, y)| {
        let (sx, sy) = world.apply(x, y);
        #[expect(clippy::cast_possible_truncation, reason = "screen coordinates")]
        Pos2::new(sx as f32, sy as f32)
    });
    painter.add(Shape::closed_line(
        corners.to_vec(),
        Stroke::new(1.5, color),
    ));
    for corner in corners {
        let handle = Rect::from_center_size(corner, Vec2::splat(7.0));
        painter.rect(
            handle,
            1.0,
            Color32::WHITE,
            Stroke::new(1.0, color),
            StrokeKind::Inside,
        );
    }
}

/// The topmost layer whose box holds `page_point`, searching deepest first; none off every layer.
#[must_use]
pub fn hit_test(page: &Page, page_x: f64, page_y: f64) -> Option<u32> {
    fn walk(layers: &[Layer], parent: &Affine, x: f64, y: f64) -> Option<u32> {
        for layer in layers.iter().rev() {
            if !layer.visible {
                continue;
            }
            let world = parent.then_after(&layer.transform);
            if let Some(found) = walk(&layer.children, &world, x, y) {
                return Some(found);
            }
            let Some(inverse) = world.inverse() else {
                continue;
            };
            let (lx, ly) = inverse.apply(x, y);
            let has_body = layer.shape != Body::None || layer.text.is_some();
            if has_body
                && (0.0..=layer.size[0]).contains(&lx)
                && (0.0..=layer.size[1]).contains(&ly)
            {
                return Some(layer.id);
            }
        }
        None
    }
    walk(&page.layers, &Affine::IDENTITY, page_x, page_y)
}

/// The box that holds every layer of a page, in page space.
#[must_use]
pub fn page_bounds(page: &Page) -> Option<Rect> {
    fn walk(layers: &[Layer], parent: &Affine, bounds: &mut Option<Rect>) {
        for layer in layers {
            let world = parent.then_after(&layer.transform);
            if layer.visible && (layer.shape != Body::None || layer.text.is_some()) {
                let rect = screen_bounds(layer, &world);
                *bounds = Some(bounds.map_or(rect, |b| b.union(rect)));
            }
            walk(&layer.children, &world, bounds);
        }
    }
    let mut bounds = None;
    walk(&page.layers, &Affine::IDENTITY, &mut bounds);
    bounds
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{Affine, StrokeSide};

    fn rectangle(id: u32, x: f64, y: f64, size: f64, children: Vec<Layer>) -> Layer {
        Layer {
            id,
            name: String::new(),
            kind: "FRAME".into(),
            shape: Body::Rectangle,
            visible: true,
            opacity: 1.0,
            transform: Affine {
                tx: x,
                ty: y,
                ..Affine::IDENTITY
            },
            size: [size, size],
            corner_radii: [0.0; 4],
            fills: Vec::new(),
            strokes: Vec::new(),
            stroke_weight: 0.0,
            stroke_side: StrokeSide::Center,
            outlines: Vec::new(),
            text: None,
            clips: false,
            children,
        }
    }

    fn page(layers: Vec<Layer>) -> Page {
        Page::for_test(layers)
    }

    #[test]
    fn a_click_picks_the_deepest_topmost_layer() {
        let inner = rectangle(2, 10.0, 10.0, 20.0, vec![]);
        let outer = rectangle(1, 100.0, 100.0, 100.0, vec![inner]);
        let above = rectangle(3, 90.0, 90.0, 30.0, vec![]);
        let page = page(vec![outer, above]);
        // Inside `above`, which is later in the order and so drawn on top of the others.
        assert_eq!(hit_test(&page, 105.0, 105.0), Some(3));
        // Inside `inner` but outside `above`.
        assert_eq!(hit_test(&page, 125.0, 125.0), Some(2));
        // Inside `outer` only.
        assert_eq!(hit_test(&page, 180.0, 180.0), Some(1));
        assert_eq!(hit_test(&page, 500.0, 500.0), None);
    }

    #[test]
    fn a_hidden_layer_is_not_picked() {
        let mut hidden = rectangle(1, 0.0, 0.0, 50.0, vec![]);
        hidden.visible = false;
        assert_eq!(hit_test(&page(vec![hidden]), 10.0, 10.0), None);
    }

    #[test]
    fn zooming_keeps_the_anchored_point_fixed() {
        let mut view = View::default();
        let origin = Pos2::new(300.0, 20.0);
        let anchor = Pos2::new(700.0, 400.0);
        let before = (anchor - origin - view.pan) / view.zoom;
        view.zoom_at(origin, anchor, 2.5);
        let after = (anchor - origin - view.pan) / view.zoom;
        assert!((before - after).length() < 1e-3);
    }
}
