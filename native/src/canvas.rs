//! Draws a page: every layer's body tessellated by lyon into egui meshes, its text laid out by
//! egui, and the selection's outline on top.

use eframe::egui::{
    self, Align, Color32, ColorImage, CornerRadius, Id, Mesh, Painter, Pos2, Rect, Shape, Stroke,
    StrokeKind, TextureFilter, TextureHandle, TextureId, TextureOptions, TextureWrapMode, Vec2,
    epaint::{RectShape, TextShape, Vertex, WHITE_UV},
    text::LayoutJob,
};
use lyon_tessellation::{
    BuffersBuilder, FillOptions, FillRule, FillTessellator, FillVertex, StrokeOptions,
    StrokeTessellator, StrokeVertex, VertexBuffers,
    math::{Box2D, Point, Transform, point},
    path::{Path, Winding, builder::BorderRadii},
};

use crate::bitmap::{ImagePaint, ScaleMode};
use crate::document::{
    Affine, Layer, LineHeight, Outline, Page, PathCommand, Shape as Body, StrokeSide,
};
use crate::paint::{Effect, Fill, GradientKind, Rgba, Stop, color_at};

/// Screen pixels at tessellation: curves flatten to within a quarter of one.
const TOLERANCE: f32 = 0.25;
/// A layer smaller than this on screen, in both directions, is not worth drawing.
const MIN_PIXELS: f32 = 0.4;
/// The longest edge, in screen pixels, of a triangle a gradient colors: its corners are all that
/// sample the ramp.
const GRADIENT_EDGE: f32 = 8.0;
/// The longest edge across a jump in color, such as where an angular gradient starts over.
const SEAM_EDGE: f32 = 1.5;
/// How far apart, in any channel, the colors at the ends of an edge are to be such a jump.
const SEAM_CONTRAST: u8 = 64;
/// How many standard deviations wide the linear ramp at a shadow's edge is: it then falls from
/// 90% to 10% over the same distance as a Gaussian's.
const SHADOW_EDGE_SIGMAS: f32 = 3.2;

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

/// What paints a mesh vertex from its screen position.
enum Paint {
    Flat(Color32),
    Gradient {
        kind: GradientKind,
        stops: Vec<Stop>,
        /// Screen to the gradient's space.
        to_gradient: Affine,
        opacity: f32,
    },
    Image {
        texture: TextureId,
        /// Screen to the image's size-normalized space, which is the texture's.
        to_image: Affine,
        tint: Color32,
        /// Nothing is painted past the image, rather than its edge or a repeat of it.
        ends_at_edge: bool,
    },
}

impl Paint {
    fn vertex(&self, p: Point) -> Vertex {
        let uv = match self {
            Self::Image { to_image, .. } => {
                let (u, v) = to_image.apply(f64::from(p.x), f64::from(p.y));
                #[expect(clippy::cast_possible_truncation, reason = "texture coordinates")]
                Pos2::new(u as f32, v as f32)
            }
            Self::Flat(_) | Self::Gradient { .. } => WHITE_UV,
        };
        Vertex {
            pos: Pos2::new(p.x, p.y),
            uv,
            color: self.at(p),
        }
    }

    fn at(&self, p: Point) -> Color32 {
        match self {
            Self::Flat(color) => *color,
            Self::Image { tint, .. } => *tint,
            Self::Gradient {
                kind,
                stops,
                to_gradient,
                opacity,
            } => {
                let (x, y) = to_gradient.apply(f64::from(p.x), f64::from(p.y));
                color32(color_at(stops, kind.position(x, y)), *opacity)
            }
        }
    }
}

/// The texture of an image at the halving whose texels are closest to the screen's pixels, kept
/// in the context for the frames to come.
fn texture_of(ctx: &egui::Context, image: &ImagePaint, texels_per_pixel: f64) -> TextureHandle {
    let largest = ctx.input(|i| i.max_texture_side);
    let levels = &image.bitmap.levels;
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "a few levels"
    )]
    let wanted = texels_per_pixel.max(1.0).log2().floor() as usize;
    let level = (wanted.min(levels.len() - 1)..levels.len())
        .find(|&i| levels[i].width.max(levels[i].height) as usize <= largest)
        .unwrap_or(levels.len() - 1);
    let repeats = image.mode == ScaleMode::Tile;
    let id = Id::unique(("bitmap", &image.bitmap.hash, level, repeats));
    if let Some(texture) = ctx.data_mut(|data| data.get_temp::<TextureHandle>(id)) {
        return texture;
    }
    let level = &levels[level];
    let pixels = ColorImage::from_rgba_unmultiplied(
        [level.width as usize, level.height as usize],
        &level.rgba,
    );
    let options = TextureOptions {
        magnification: TextureFilter::Linear,
        minification: TextureFilter::Linear,
        wrap_mode: if repeats {
            TextureWrapMode::Repeat
        } else {
            TextureWrapMode::ClampToEdge
        },
        mipmap_mode: None,
    };
    let texture = ctx.load_texture("image fill", pixels, options);
    ctx.data_mut(|data| data.insert_temp(id, texture.clone()));
    texture
}

fn image_paint(
    ctx: &egui::Context,
    image: &ImagePaint,
    layer: &Layer,
    world: &Affine,
    opacity: f32,
) -> Option<Paint> {
    let to_screen = world.then_after(&image.to_layer(layer.size));
    let screen_to_texel = to_screen.inverse()?;
    let texels_per_pixel = (screen_to_texel.a * screen_to_texel.d
        - screen_to_texel.b * screen_to_texel.c)
        .abs()
        .sqrt();
    let [width, height] = image.bitmap.size();
    let normalize = Affine {
        a: 1.0 / width,
        d: 1.0 / height,
        ..Affine::IDENTITY
    };
    Some(Paint::Image {
        texture: texture_of(ctx, image, texels_per_pixel).id(),
        to_image: normalize.then_after(&screen_to_texel),
        tint: color32(Rgba([1.0; 4]), image.opacity * opacity),
        ends_at_edge: image.mode == ScaleMode::Fit,
    })
}

fn paint_for(
    ctx: &egui::Context,
    fill: &Fill,
    layer: &Layer,
    world: &Affine,
    opacity: f32,
) -> Paint {
    if let Fill::Image(image) = fill
        && let Some(paint) = image_paint(ctx, image, layer, world, opacity)
    {
        return paint;
    }
    let Fill::Gradient {
        kind,
        stops,
        to_gradient,
    } = fill
    else {
        return Paint::Flat(color32(fill.representative(), opacity));
    };
    let [w, h] = layer.size;
    let normalize = Affine {
        a: 1.0 / w.max(1.0),
        b: 0.0,
        c: 0.0,
        d: 1.0 / h.max(1.0),
        tx: 0.0,
        ty: 0.0,
    };
    let Some(screen_to_layer) = world.inverse() else {
        return Paint::Flat(color32(fill.representative(), opacity));
    };
    Paint::Gradient {
        kind: *kind,
        stops: stops.clone(),
        to_gradient: to_gradient.then_after(&normalize.then_after(&screen_to_layer)),
        opacity,
    }
}

struct Tessellated {
    buffers: VertexBuffers<Vertex, u32>,
}

impl Tessellated {
    /// Splits the triangles in view until a gradient has a corner every few pixels. Whether an
    /// edge splits depends on the edge alone, so neighbors stay joined.
    fn refine(&mut self, paint: &Paint, visible: Rect) {
        if !matches!(paint, Paint::Gradient { .. }) {
            return;
        }
        let vertices = &mut self.buffers.vertices;
        let mut pending = std::mem::take(&mut self.buffers.indices);
        let mut done = Vec::with_capacity(pending.len());
        let mut midpoints = std::collections::HashMap::new();
        while let Some(c) = pending.pop() {
            let (Some(b), Some(a)) = (pending.pop(), pending.pop()) else {
                break;
            };
            let corners = [a, b, c];
            let at = corners.map(|i| vertices[i as usize].pos);
            if !Rect::from_points(&at).intersects(visible) {
                done.extend(corners);
                continue;
            }
            // The midpoint of the edge leaving each corner, when that edge is long.
            let mid = [0, 1, 2].map(|i| {
                let (from, to) = (at[i], at[(i + 1) % 3]);
                let (p, q) = (corners[i], corners[(i + 1) % 3]);
                let length = from.distance(to);
                let [start, end] = [p, q].map(|i| vertices[i as usize].color.to_array());
                let jumps = start
                    .iter()
                    .zip(end)
                    .any(|(a, b)| a.abs_diff(b) > SEAM_CONTRAST);
                (length > GRADIENT_EDGE || (jumps && length > SEAM_EDGE)).then(|| {
                    *midpoints.entry((p.min(q), p.max(q))).or_insert_with(|| {
                        let pos = from.lerp(to, 0.5);
                        vertices.push(paint.vertex(point(pos.x, pos.y)));
                        #[expect(clippy::cast_possible_truncation, reason = "egui indexes in u32")]
                        {
                            (vertices.len() - 1) as u32
                        }
                    })
                })
            });
            match mid {
                [None, None, None] => done.extend(corners),
                [Some(ab), Some(bc), Some(ca)] => {
                    pending.extend([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca]);
                }
                _ => {
                    // Rotate so that the first edge splits and the third does not.
                    let first = (0..3)
                        .find(|&i| mid[i].is_some() && mid[(i + 2) % 3].is_none())
                        .unwrap_or(0);
                    let [a, b, c] = [0, 1, 2].map(|i| corners[(first + i) % 3]);
                    let ab = mid[first].unwrap_or(a);
                    match mid[(first + 1) % 3] {
                        Some(bc) => pending.extend([a, ab, c, ab, bc, c, ab, b, bc]),
                        None => pending.extend([a, ab, c, ab, b, c]),
                    }
                }
            }
        }
        self.buffers.indices = done;
    }

    /// Cuts the triangles to where the texture coordinates lie inside the image, for a paint
    /// that ends at its edge. Coordinates run straight across a triangle, so the cut is exact.
    fn cut_to_image(&mut self) {
        let vertices = &mut self.buffers.vertices;
        let indices = std::mem::take(&mut self.buffers.indices);
        for triangle in indices.as_chunks::<3>().0 {
            let mut polygon: Vec<Vertex> = triangle.iter().map(|&i| vertices[i as usize]).collect();
            // How far inside each side of the image a corner is.
            let sides: [fn(Pos2) -> f32; 4] =
                [|uv| uv.x, |uv| 1.0 - uv.x, |uv| uv.y, |uv| 1.0 - uv.y];
            for inside in sides {
                let mut kept = Vec::with_capacity(polygon.len() + 1);
                for (i, &from) in polygon.iter().enumerate() {
                    let to = polygon[(i + 1) % polygon.len()];
                    let (a, b) = (inside(from.uv), inside(to.uv));
                    if a >= 0.0 {
                        kept.push(from);
                    }
                    if (a < 0.0) != (b < 0.0) {
                        let k = a / (a - b);
                        kept.push(Vertex {
                            pos: from.pos.lerp(to.pos, k),
                            uv: from.uv.lerp(to.uv, k),
                            color: from.color,
                        });
                    }
                }
                polygon = kept;
            }
            #[expect(clippy::cast_possible_truncation, reason = "egui indexes in u32")]
            let first = vertices.len() as u32;
            #[expect(clippy::cast_possible_truncation, reason = "at most seven corners")]
            let corners = polygon.len() as u32;
            vertices.extend(polygon);
            for i in 1..corners.saturating_sub(1) {
                self.buffers
                    .indices
                    .extend([first, first + i, first + i + 1]);
            }
        }
    }

    /// The mesh as the paint colors it.
    fn into_shape(mut self, paint: &Paint, visible: Rect) -> Option<Shape> {
        self.refine(paint, visible);
        let texture = match paint {
            Paint::Image {
                texture,
                ends_at_edge,
                ..
            } => {
                if *ends_at_edge {
                    self.cut_to_image();
                }
                *texture
            }
            Paint::Flat(_) | Paint::Gradient { .. } => TextureId::default(),
        };
        if self.buffers.indices.is_empty() {
            return None;
        }
        Some(Shape::mesh(Mesh {
            vertices: self.buffers.vertices,
            indices: self.buffers.indices,
            texture_id: texture,
        }))
    }
}

fn fill_mesh(path: &Path, rule: FillRule, paint: &Paint, visible: Rect) -> Option<Shape> {
    let mut buffers = VertexBuffers::new();
    FillTessellator::new()
        .tessellate_path(
            path,
            &FillOptions::tolerance(TOLERANCE).with_fill_rule(rule),
            &mut BuffersBuilder::new(&mut buffers, |v: FillVertex| paint.vertex(v.position())),
        )
        .ok()?;
    Tessellated { buffers }.into_shape(paint, visible)
}

fn stroke_mesh(path: &Path, width: f32, paint: &Paint, visible: Rect) -> Option<Shape> {
    let mut buffers = VertexBuffers::new();
    StrokeTessellator::new()
        .tessellate_path(
            path,
            &StrokeOptions::tolerance(TOLERANCE).with_line_width(width),
            &mut BuffersBuilder::new(&mut buffers, |v: StrokeVertex| paint.vertex(v.position())),
        )
        .ok()?;
    Tessellated { buffers }.into_shape(paint, visible)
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

/// The drop shadows of a filled, upright rectangle or circle, softened by egui: it cannot blur
/// another outline, or keep a shadow out from under a translucent fill.
fn drop_shadows(layer: &Layer, world: &Affine, opacity: f32) -> Vec<Shape> {
    let [w, h] = layer.size;
    let radius = match layer.shape {
        Body::Rectangle => layer.corner_radii,
        #[expect(clippy::cast_possible_truncation, reason = "a radius in layer units")]
        Body::Ellipse if (w - h).abs() < 0.5 => [(w / 2.0) as f32; 4],
        _ => return Vec::new(),
    };
    let upright = world.b.abs() < 1e-9 && world.c.abs() < 1e-9;
    if !upright || layer.fills.is_empty() {
        return Vec::new();
    }
    let scale = scale_of(world);
    let bounds = screen_bounds(layer, world);
    layer
        .effects
        .iter()
        .filter_map(|effect| {
            let Effect::DropShadow { shadow, .. } = effect else {
                return None;
            };
            let [x, y] = shadow.offset;
            let rect = bounds
                .translate(Vec2::new(x, y) * scale)
                .expand(shadow.spread * scale);
            let [nw, ne, se, sw] = radius.map(|r| {
                #[expect(
                    clippy::cast_possible_truncation,
                    clippy::cast_sign_loss,
                    reason = "clamped to what egui holds"
                )]
                {
                    (r * scale).round().clamp(0.0, 255.0) as u8
                }
            });
            let corners = CornerRadius { nw, ne, sw, se };
            let shape = RectShape::filled(rect, corners, color32(shadow.color, opacity))
                .with_blur_width(shadow.sigma * scale * SHADOW_EDGE_SIGMAS);
            Some(Shape::Rect(shape))
        })
        .collect()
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
    let visible = painter.clip_rect();
    let mut shapes = drop_shadows(layer, world, opacity);
    if let Some((path, rule)) = &body {
        let path = path.clone().transformed(&to_screen);
        for fill in &layer.fills {
            shapes.extend(fill_mesh(
                &path,
                *rule,
                &paint_for(painter.ctx(), fill, layer, world, opacity),
                visible,
            ));
        }
    }
    if layer.shape == Body::Outlines {
        for outline in layer.shape_outlines() {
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
                    &paint_for(painter.ctx(), fill, layer, world, opacity),
                    visible,
                ));
            }
        }
    }
    if layer.strokes_from_outlines() {
        for stroke in &layer.strokes {
            let paint = paint_for(painter.ctx(), stroke, layer, world, opacity);
            for outline in &layer.stroke_outlines {
                let path = outline_path(outline).transformed(&to_screen);
                let rule = if outline.even_odd {
                    FillRule::EvenOdd
                } else {
                    FillRule::NonZero
                };
                shapes.extend(fill_mesh(&path, rule, &paint, visible));
            }
        }
    } else if layer.stroke_weight > 0.0 && !layer.strokes.is_empty() {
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
            let paint = paint_for(painter.ctx(), stroke, layer, world, opacity);
            if let Some(path) = &stroke_path {
                shapes.extend(stroke_mesh(
                    path,
                    layer.stroke_weight * scale,
                    &paint,
                    visible,
                ));
            } else if layer.shape == Body::Outlines {
                for outline in layer.shape_outlines() {
                    let path = outline_path(outline).transformed(&to_screen);
                    shapes.extend(stroke_mesh(
                        &path,
                        layer.stroke_weight * scale,
                        &paint,
                        visible,
                    ));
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
    for section in &mut job.sections {
        section.format.extra_letter_spacing = text.letter_spacing * scale;
        if let Some(LineHeight::Pixels(height)) = text.line_height {
            section.format.line_height = Some(height * scale);
        }
    }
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
            effects: Vec::new(),
            outlines: Vec::new(),
            stroke_outlines: Vec::new(),
            network_outlines: Vec::new(),
            text: None,
            clips: false,
            children,
        }
    }

    #[test]
    fn a_radial_paint_runs_from_the_center_to_a_radius_of_one_half() {
        let stops = vec![
            Stop {
                position: 0.0,
                color: Rgba([1.0, 0.0, 0.0, 1.0]),
            },
            Stop {
                position: 1.0,
                color: Rgba([0.0, 0.0, 1.0, 1.0]),
            },
        ];
        let paint = Paint::Gradient {
            kind: GradientKind::Radial,
            stops,
            to_gradient: Affine::IDENTITY,
            opacity: 1.0,
        };
        assert_eq!(paint.at(point(0.5, 0.5)), Color32::from_rgb(255, 0, 0));
        assert_eq!(paint.at(point(1.0, 0.5)), Color32::from_rgb(0, 0, 255));
        assert_eq!(paint.at(point(0.5, 0.0)), Color32::from_rgb(0, 0, 255));
        assert_eq!(paint.at(point(5.0, 5.0)), Color32::from_rgb(0, 0, 255));
    }

    #[test]
    fn a_gradient_is_sampled_inside_a_shape_and_not_only_at_its_corners() {
        let stop = |position, color| Stop { position, color };
        let paint = Paint::Gradient {
            kind: GradientKind::Diamond,
            stops: vec![
                stop(0.0, Rgba([1.0, 0.0, 0.0, 1.0])),
                stop(1.0, Rgba([0.0, 0.0, 1.0, 1.0])),
            ],
            to_gradient: Affine {
                a: 0.01,
                d: 0.01,
                ..Affine::IDENTITY
            },
            opacity: 1.0,
        };
        let path = rect_path(100.0, 100.0, [0.0; 4], 0.0);
        let visible = Rect::from_min_size(Pos2::ZERO, Vec2::splat(100.0));
        let Some(Shape::Mesh(mesh)) = fill_mesh(&path, FillRule::NonZero, &paint, visible) else {
            panic!("a filled square tessellates to a mesh");
        };
        let middle = Pos2::new(50.0, 50.0);
        assert!(
            mesh.vertices
                .iter()
                .any(|v| v.pos.distance(middle) < GRADIENT_EDGE && v.color.r() > 200)
        );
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
