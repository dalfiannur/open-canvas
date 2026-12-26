//! An opened `.fig` file as an owned tree the window can edit: the pages of the Rust reader, each
//! layer with the values the canvas and the panels show.

use std::fmt;

use open_pencil_fig::{
    Document as FigDocument,
    expand::OccurrenceId,
    model::{
        Matrix, NodeChange, NodeType, Paint, PaintType, StrokeAlign, TextAlignHorizontal, Vector,
    },
};

/// A transform from a layer's own space to its parent's: `x' = a·x + c·y + tx`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Affine {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub tx: f64,
    pub ty: f64,
}

impl Affine {
    pub const IDENTITY: Self = Self {
        a: 1.0,
        b: 0.0,
        c: 0.0,
        d: 1.0,
        tx: 0.0,
        ty: 0.0,
    };

    fn from_matrix(m: &Matrix) -> Self {
        Self {
            a: m.m00,
            b: m.m10,
            c: m.m01,
            d: m.m11,
            tx: m.m02,
            ty: m.m12,
        }
    }

    /// `self` applied after `inner`.
    #[must_use]
    pub fn then_after(&self, inner: &Self) -> Self {
        Self {
            a: self.a * inner.a + self.c * inner.b,
            b: self.b * inner.a + self.d * inner.b,
            c: self.a * inner.c + self.c * inner.d,
            d: self.b * inner.c + self.d * inner.d,
            tx: self.a * inner.tx + self.c * inner.ty + self.tx,
            ty: self.b * inner.tx + self.d * inner.ty + self.ty,
        }
    }

    #[must_use]
    pub fn apply(&self, x: f64, y: f64) -> (f64, f64) {
        (
            self.a * x + self.c * y + self.tx,
            self.b * x + self.d * y + self.ty,
        )
    }

    /// The inverse, or none when the transform flattens the plane.
    #[must_use]
    pub fn inverse(&self) -> Option<Self> {
        let det = self.a * self.d - self.b * self.c;
        if det.abs() < 1e-12 {
            return None;
        }
        let (a, b, c, d) = (self.d / det, -self.b / det, -self.c / det, self.a / det);
        Some(Self {
            a,
            b,
            c,
            d,
            tx: -(a * self.tx + c * self.ty),
            ty: -(b * self.tx + d * self.ty),
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rgba(pub [f32; 4]);

#[derive(Debug, Clone)]
pub struct Stop {
    pub position: f32,
    pub color: Rgba,
}

#[derive(Debug, Clone)]
pub enum Fill {
    Solid(Rgba),
    /// A linear gradient: stops along the first axis of the transform's gradient space, which
    /// maps the layer's size-normalized space.
    Linear {
        stops: Vec<Stop>,
        to_gradient: Affine,
    },
    /// A paint the window does not draw yet: the other gradients, images, and patterns. Shown as
    /// the mean of its color or a neutral grey.
    Approximate(Rgba),
}

impl Fill {
    #[must_use]
    pub fn representative(&self) -> Rgba {
        match self {
            Self::Solid(c) | Self::Approximate(c) => *c,
            Self::Linear { stops, .. } => stops.first().map_or(Rgba([0.5; 4]), |s| s.color),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Align {
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone)]
pub struct Text {
    pub characters: String,
    pub size: f32,
    pub align: Align,
}

/// One filled outline from a layer's `fillGeometry`, in the layer's own space.
#[derive(Debug, Clone)]
pub struct Outline {
    pub commands: Vec<PathCommand>,
    pub even_odd: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PathCommand {
    Move([f32; 2]),
    Line([f32; 2]),
    Cubic([f32; 2], [f32; 2], [f32; 2]),
    Close,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shape {
    /// Draws nothing itself: a group, or a layer without a body.
    None,
    Rectangle,
    Ellipse,
    Outlines,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StrokeSide {
    Center,
    Inside,
    Outside,
}

#[derive(Debug, Clone)]
pub struct Layer {
    /// Unique in its document: the key for selection and egui's widget ids.
    pub id: u32,
    pub name: String,
    pub kind: String,
    pub shape: Shape,
    pub visible: bool,
    pub opacity: f32,
    pub transform: Affine,
    pub size: [f64; 2],
    pub corner_radii: [f32; 4],
    pub fills: Vec<Fill>,
    pub strokes: Vec<Fill>,
    pub stroke_weight: f32,
    pub stroke_side: StrokeSide,
    pub outlines: Vec<Outline>,
    pub text: Option<Text>,
    pub clips: bool,
    pub children: Vec<Self>,
}

impl Layer {
    pub fn find_mut(&mut self, id: u32) -> Option<&mut Self> {
        if self.id == id {
            return Some(self);
        }
        self.children
            .iter_mut()
            .find_map(|child| child.find_mut(id))
    }
}

#[derive(Debug, Clone)]
pub struct Page {
    pub name: String,
    pub layers: Vec<Layer>,
    loaded: bool,
}

impl Page {
    pub fn find_mut(&mut self, id: u32) -> Option<&mut Layer> {
        self.layers.iter_mut().find_map(|layer| layer.find_mut(id))
    }

    #[cfg(test)]
    pub fn for_test(layers: Vec<Layer>) -> Self {
        Self {
            name: String::new(),
            layers,
            loaded: true,
        }
    }

    /// Moves a layer by `(dx, dy)` in page space, whatever its ancestors' scale or rotation.
    pub fn translate(&mut self, id: u32, dx: f64, dy: f64) {
        let Some((layer, world)) = self.with_world(id) else {
            return;
        };
        let Some(page_to_parent) = layer
            .transform
            .inverse()
            .map(|inverse| world.then_after(&inverse))
            .and_then(|parent_to_page| parent_to_page.inverse())
        else {
            return;
        };
        let (mx, my) = (
            page_to_parent.a * dx + page_to_parent.c * dy,
            page_to_parent.b * dx + page_to_parent.d * dy,
        );
        if let Some(layer) = self.find_mut(id) {
            layer.transform.tx += mx;
            layer.transform.ty += my;
        }
    }

    /// The layer with the given id and the transform from its space to the page's.
    #[must_use]
    pub fn with_world(&self, id: u32) -> Option<(&Layer, Affine)> {
        fn walk<'a>(layers: &'a [Layer], id: u32, parent: &Affine) -> Option<(&'a Layer, Affine)> {
            layers.iter().find_map(|layer| {
                let world = parent.then_after(&layer.transform);
                if layer.id == id {
                    return Some((layer, world));
                }
                walk(&layer.children, id, &world)
            })
        }
        walk(&self.layers, id, &Affine::IDENTITY)
    }
}

/// An opened `.fig` file. Its pages are read when first shown: expanding every instance of a
/// large file takes far longer than listing its pages.
pub struct Document {
    fig: FigDocument,
    pub pages: Vec<Page>,
    next_id: u32,
}

#[derive(Debug)]
pub enum LoadError {
    Fig(open_pencil_fig::Error),
}

impl fmt::Display for LoadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Fig(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for LoadError {}

impl From<open_pencil_fig::Error> for LoadError {
    fn from(error: open_pencil_fig::Error) -> Self {
        Self::Fig(error)
    }
}

impl Document {
    /// Opens a `.fig` file and lists its pages, without reading their layers.
    ///
    /// # Errors
    /// When the bytes are not a readable `.fig` file.
    pub fn open(bytes: &[u8]) -> Result<Self, LoadError> {
        let fig = FigDocument::open(bytes)?;
        let pages = fig
            .index
            .pages
            .iter()
            .enumerate()
            .map(|(position, &record)| {
                Ok(Page {
                    name: fig
                        .record(record)?
                        .name()
                        .cloned()
                        .unwrap_or_else(|| format!("Page {}", position + 1)),
                    layers: Vec::new(),
                    loaded: false,
                })
            })
            .collect::<open_pencil_fig::Result<Vec<_>>>()?;
        Ok(Self {
            fig,
            pages,
            next_id: 0,
        })
    }

    /// Reads the layers of the page at `position`, instances expanded; does nothing for a page
    /// already read.
    ///
    /// # Errors
    /// When a layer of the page cannot be read.
    pub fn load_page(&mut self, position: usize) -> Result<(), LoadError> {
        if self.pages.get(position).is_none_or(|page| page.loaded) {
            return Ok(());
        }
        let Some(expansion) = self.fig.expand_page(position) else {
            return Ok(());
        };
        let values = self.fig.properties(&expansion)?;
        let roots: Vec<OccurrenceId> = expansion
            .occurrences
            .keys()
            .filter(|&at| expansion.occurrences[at].parent == OccurrenceId::NONE)
            .flat_map(|root| {
                // The page's own layer holds the layers shown on it.
                let children: Vec<OccurrenceId> = expansion.children_of(root).collect();
                if children.is_empty() {
                    vec![root]
                } else {
                    children
                }
            })
            .collect();
        let mut next_id = self.next_id;
        let layers = roots
            .into_iter()
            .map(|at| layer_of(&self.fig, &expansion, &values, at, &mut next_id))
            .collect::<open_pencil_fig::Result<Vec<_>>>()?;
        self.next_id = next_id;
        let page = &mut self.pages[position];
        page.layers = layers;
        page.loaded = true;
        Ok(())
    }
}

fn layer_of(
    fig: &FigDocument,
    expansion: &open_pencil_fig::Expansion<'_>,
    values: &open_pencil_fig::Properties<'_>,
    at: OccurrenceId,
    next_id: &mut u32,
) -> open_pencil_fig::Result<Layer> {
    let fields = values.of(at)?;
    let id = *next_id;
    *next_id += 1;
    let children = expansion
        .children_of(at)
        .collect::<Vec<_>>()
        .into_iter()
        .map(|child| layer_of(fig, expansion, values, child, next_id))
        .collect::<open_pencil_fig::Result<Vec<_>>>()?;
    Ok(read_layer(fig, &fields, id, children))
}

fn rgba(paint: &Paint, color: &open_pencil_fig::model::Color) -> Rgba {
    let opacity = paint.opacity.unwrap_or(1.0);
    #[expect(clippy::cast_possible_truncation, reason = "colors are 0..=1")]
    Rgba([
        color.r as f32,
        color.g as f32,
        color.b as f32,
        (color.a * opacity) as f32,
    ])
}

fn fills_of(paints: Option<&Vec<Paint>>) -> Vec<Fill> {
    paints
        .into_iter()
        .flatten()
        .filter(|paint| paint.visible != Some(false))
        .map(|paint| {
            #[expect(clippy::cast_possible_truncation, reason = "opacity is 0..=1")]
            let neutral = Rgba([0.5, 0.5, 0.5, paint.opacity.unwrap_or(1.0) as f32]);
            match paint.r#type {
                Some(PaintType::Solid) => paint
                    .color
                    .as_ref()
                    .map_or(Fill::Approximate(neutral), |c| Fill::Solid(rgba(paint, c))),
                Some(PaintType::GradientLinear) => {
                    let stops: Vec<Stop> = paint
                        .stops
                        .iter()
                        .flatten()
                        .map(|stop| Stop {
                            #[expect(clippy::cast_possible_truncation, reason = "0..=1")]
                            position: stop.position as f32,
                            color: rgba(paint, &stop.color),
                        })
                        .collect();
                    match (&paint.transform, stops.is_empty()) {
                        (Some(m), false) => Fill::Linear {
                            stops,
                            to_gradient: Affine::from_matrix(m),
                        },
                        _ => Fill::Approximate(neutral),
                    }
                }
                Some(
                    PaintType::GradientRadial
                    | PaintType::GradientAngular
                    | PaintType::GradientDiamond,
                ) => paint
                    .stops
                    .as_ref()
                    .and_then(|stops| stops.get(stops.len() / 2))
                    .map_or(Fill::Approximate(neutral), |stop| {
                        Fill::Approximate(rgba(paint, &stop.color))
                    }),
                _ => Fill::Approximate(neutral),
            }
        })
        .collect()
}

fn read_layer(fig: &FigDocument, fields: &NodeChange, id: u32, children: Vec<Layer>) -> Layer {
    let kind = fields.r#type().cloned();
    let size = fields.size().map_or([0.0, 0.0], |Vector { x, y }| [*x, *y]);
    let uniform = fields.corner_radius().unwrap_or(0.0);
    let independent = [
        fields.rectangle_top_left_corner_radius(),
        fields.rectangle_top_right_corner_radius(),
        fields.rectangle_bottom_right_corner_radius(),
        fields.rectangle_bottom_left_corner_radius(),
    ];
    #[expect(
        clippy::cast_possible_truncation,
        reason = "radii are screen-scale numbers"
    )]
    let corner_radii = independent.map(|radius| radius.unwrap_or(uniform) as f32);
    let outlines: Vec<Outline> = fields
        .fill_geometry()
        .into_iter()
        .flatten()
        .filter_map(|path| {
            let blob = fig.blob(path.commands_blob?)?;
            Some(Outline {
                commands: decode_commands(blob),
                even_odd: matches!(
                    path.winding_rule,
                    Some(open_pencil_fig::model::WindingRule::Odd)
                ),
            })
        })
        .collect();
    let shape = match kind {
        Some(NodeType::Ellipse) if outlines.is_empty() => Shape::Ellipse,
        Some(
            NodeType::Frame
            | NodeType::Symbol
            | NodeType::Instance
            | NodeType::Rectangle
            | NodeType::RoundedRectangle
            | NodeType::Section
            | NodeType::Slide
            | NodeType::Sticky
            | NodeType::Widget
            | NodeType::Table
            | NodeType::TableCell,
        ) => Shape::Rectangle,
        Some(NodeType::Group | NodeType::Canvas | NodeType::Document | NodeType::Text) | None => {
            Shape::None
        }
        Some(_) if outlines.is_empty() => Shape::None,
        Some(_) => Shape::Outlines,
    };
    let text = (kind == Some(NodeType::Text))
        .then(|| fields.text_data())
        .flatten()
        .and_then(|data| {
            data.characters.clone().map(|characters| Text {
                characters,
                #[expect(clippy::cast_possible_truncation, reason = "font sizes are small")]
                size: fields.font_size().unwrap_or(12.0) as f32,
                align: match fields.text_align_horizontal() {
                    Some(TextAlignHorizontal::Center) => Align::Center,
                    Some(TextAlignHorizontal::Right) => Align::Right,
                    _ => Align::Left,
                },
            })
        });
    #[expect(clippy::cast_possible_truncation, reason = "opacity is 0..=1")]
    Layer {
        id,
        name: fields.name().cloned().unwrap_or_default(),
        kind: kind
            .as_ref()
            .map_or_else(|| "NONE".into(), |k| format!("{k:?}")),
        shape,
        visible: fields.visible().unwrap_or(true),
        opacity: fields.opacity().unwrap_or(1.0) as f32,
        transform: fields
            .transform()
            .map_or(Affine::IDENTITY, Affine::from_matrix),
        size,
        corner_radii,
        fills: fills_of(fields.fill_paints()),
        strokes: fills_of(fields.stroke_paints()),
        stroke_weight: fields.stroke_weight().unwrap_or(0.0) as f32,
        stroke_side: match fields.stroke_align() {
            Some(StrokeAlign::Inside) => StrokeSide::Inside,
            Some(StrokeAlign::Outside) => StrokeSide::Outside,
            _ => StrokeSide::Center,
        },
        outlines,
        text,
        clips: matches!(
            kind,
            Some(NodeType::Frame | NodeType::Symbol | NodeType::Instance | NodeType::Section)
        ) && fields.frame_mask_disabled() != Some(true),
        children,
    }
}

const COMMAND_CLOSE: u8 = 0;
const COMMAND_MOVE: u8 = 1;
const COMMAND_LINE: u8 = 2;
const COMMAND_QUAD: u8 = 3;
const COMMAND_CUBIC: u8 = 4;

/// Figma's path commands: a byte, then little-endian `f32` coordinates, ending where the bytes
/// end or at a command this reader does not know.
#[must_use]
pub fn decode_commands(blob: &[u8]) -> Vec<PathCommand> {
    let mut commands = Vec::new();
    let mut at = 0;
    let mut current = [0.0_f32; 2];
    let read = |at: &mut usize| -> Option<[f32; 2]> {
        let x = f32::from_le_bytes(blob.get(*at..*at + 4)?.try_into().ok()?);
        let y = f32::from_le_bytes(blob.get(*at + 4..*at + 8)?.try_into().ok()?);
        *at += 8;
        Some([x, y])
    };
    while let Some(&command) = blob.get(at) {
        at += 1;
        match command {
            COMMAND_CLOSE => commands.push(PathCommand::Close),
            COMMAND_MOVE => {
                let Some(p) = read(&mut at) else { break };
                current = p;
                commands.push(PathCommand::Move(p));
            }
            COMMAND_LINE => {
                let Some(p) = read(&mut at) else { break };
                current = p;
                commands.push(PathCommand::Line(p));
            }
            COMMAND_QUAD => {
                let (Some(control), Some(end)) = (read(&mut at), read(&mut at)) else {
                    break;
                };
                let lift = |from: f32, to: f32| from + 2.0 / 3.0 * (to - from);
                commands.push(PathCommand::Cubic(
                    [lift(current[0], control[0]), lift(current[1], control[1])],
                    [lift(end[0], control[0]), lift(end[1], control[1])],
                    end,
                ));
                current = end;
            }
            COMMAND_CUBIC => {
                let (Some(a), Some(b), Some(end)) = (read(&mut at), read(&mut at), read(&mut at))
                else {
                    break;
                };
                current = end;
                commands.push(PathCommand::Cubic(a, b, end));
            }
            _ => break,
        }
    }
    commands
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_each_command() {
        let mut blob = vec![COMMAND_MOVE];
        for v in [1.0_f32, 2.0] {
            blob.extend(v.to_le_bytes());
        }
        blob.push(COMMAND_LINE);
        for v in [3.0_f32, 4.0] {
            blob.extend(v.to_le_bytes());
        }
        blob.push(COMMAND_CLOSE);
        assert_eq!(
            decode_commands(&blob),
            [
                PathCommand::Move([1.0, 2.0]),
                PathCommand::Line([3.0, 4.0]),
                PathCommand::Close
            ]
        );
    }

    #[test]
    fn stops_at_a_truncated_command() {
        let blob = [COMMAND_MOVE, 0, 0, 0];
        assert!(decode_commands(&blob).is_empty());
    }

    #[test]
    fn affine_inverse_round_trips() {
        let t = Affine {
            a: 2.0,
            b: 1.0,
            c: -1.0,
            d: 3.0,
            tx: 5.0,
            ty: -7.0,
        };
        let (x, y) = t.apply(4.0, 9.0);
        let (bx, by) = t.inverse().unwrap().apply(x, y);
        assert!((bx - 4.0).abs() < 1e-9 && (by - 9.0).abs() < 1e-9);
    }

    fn layer(id: u32, transform: Affine, size: [f64; 2], children: Vec<Layer>) -> Layer {
        Layer {
            id,
            name: String::new(),
            kind: "FRAME".into(),
            shape: Shape::Rectangle,
            visible: true,
            opacity: 1.0,
            transform,
            size,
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

    fn at(tx: f64, ty: f64) -> Affine {
        Affine {
            tx,
            ty,
            ..Affine::IDENTITY
        }
    }

    #[test]
    fn translating_moves_a_layer_by_page_distance_under_a_scaled_parent() {
        let scaled = Affine {
            a: 2.0,
            d: 4.0,
            ..at(100.0, 50.0)
        };
        let mut page = Page {
            name: String::new(),
            layers: vec![layer(
                0,
                scaled,
                [100.0, 100.0],
                vec![layer(1, at(10.0, 10.0), [5.0, 5.0], vec![])],
            )],
            loaded: true,
        };
        let before = page.with_world(1).unwrap().1.apply(0.0, 0.0);
        page.translate(1, 30.0, 40.0);
        let after = page.with_world(1).unwrap().1.apply(0.0, 0.0);
        assert!((after.0 - before.0 - 30.0).abs() < 1e-9);
        assert!((after.1 - before.1 - 40.0).abs() < 1e-9);
    }

    #[test]
    fn opens_a_fixture_with_layers() {
        let bytes = include_bytes!("../../tests/fixtures/circle-text.fig");
        let mut document = Document::open(bytes).unwrap();
        assert!(!document.pages.is_empty());
        assert!(document.pages.iter().all(|page| page.layers.is_empty()));
        for position in 0..document.pages.len() {
            document.load_page(position).unwrap();
        }
        assert!(document.pages.iter().any(|page| !page.layers.is_empty()));
    }
}
