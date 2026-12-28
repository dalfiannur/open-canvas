//! An opened `.fig` file as an owned tree the window can edit: the pages of the Rust reader, each
//! layer with the values the canvas and the panels show.

use std::{collections::HashMap, fmt, sync::Arc};

use open_pencil_fig::{
    Document as FigDocument,
    expand::{OccurrenceFlags, OccurrenceId},
    model::{Matrix, NodeChange, NodeType, StrokeAlign, TextAlignHorizontal, Vector},
};

use crate::bitmap::Bitmap;
use crate::compose::{Blend, Mask, blends_of};
use crate::network::Network;
use crate::paint::{Effect, Fill, effects_of, fills_of};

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

    pub fn from_matrix(m: &Matrix) -> Self {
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
    /// The font family the layer names, empty when it names none.
    pub family: String,
    /// The CSS weight of the font style the layer names (`SemiBold` is 600), 400 when it names none.
    pub weight: f32,
    pub italic: bool,
    /// The distance between baselines, or none when the font's own applies.
    pub line_height: Option<LineHeight>,
    /// The font's own line height per em as Figma measured it when it laid the text out, which
    /// holds where the font is not at hand. None when the file keeps no layout, or the layer
    /// states its line height in pixels.
    pub natural_line_height: Option<f32>,
    /// Extra space after each glyph in pixels.
    pub letter_spacing: f32,
}

/// A line height as a Figma layer states it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LineHeight {
    Pixels(f32),
    /// A percentage of the font's own line height, so 100 is the automatic one.
    OfFont(f32),
}

#[expect(clippy::cast_possible_truncation, reason = "font metrics are small")]
fn line_height_of(number: &open_pencil_fig::model::Number) -> Option<LineHeight> {
    use open_pencil_fig::model::NumberUnits;
    match number.units {
        NumberUnits::Pixels => Some(LineHeight::Pixels(number.value as f32)),
        NumberUnits::Percent => Some(LineHeight::OfFont(number.value as f32)),
        _ => None,
    }
}

/// A letter spacing in pixels from a Figma number in pixels or percent of the font size; none
/// for a raw or unlisted unit.
#[expect(clippy::cast_possible_truncation, reason = "font metrics are small")]
fn pixels_of(number: &open_pencil_fig::model::Number, size: f32) -> Option<f32> {
    use open_pencil_fig::model::NumberUnits;
    match number.units {
        NumberUnits::Pixels => Some(number.value as f32),
        NumberUnits::Percent => Some(number.value as f32 / 100.0 * size),
        _ => None,
    }
}

/// The font's own line height per em, from the height of the first line Figma laid out.
#[expect(clippy::cast_possible_truncation, reason = "font metrics are small")]
fn natural_line_height_of(
    fields: &NodeChange,
    size: f32,
    stated: Option<LineHeight>,
) -> Option<f32> {
    let of_font = match stated {
        Some(LineHeight::Pixels(_)) => return None,
        Some(LineHeight::OfFont(percent)) => percent / 100.0,
        None => 1.0,
    };
    let laid = fields
        .derived_text_data()?
        .baselines
        .as_ref()?
        .first()?
        .line_height? as f32;
    let em = laid / size / of_font;
    (em.is_finite() && em > 0.0).then_some(em)
}

/// The CSS weight a Figma font style names; `Regular` and anything unrecognized is 400.
fn weight_of(style: &str) -> f32 {
    const WEIGHTS: [(&str, f32); 8] = [
        ("thin", 100.0),
        ("extralight", 200.0),
        ("light", 300.0),
        ("medium", 500.0),
        ("semibold", 600.0),
        ("extrabold", 800.0),
        ("bold", 700.0),
        ("black", 900.0),
    ];
    let style = style.to_ascii_lowercase().replace([' ', '-'], "");
    WEIGHTS
        .iter()
        .find(|(name, _)| style.contains(name))
        .map_or(400.0, |&(_, weight)| weight)
}

fn italic_of(style: &str) -> bool {
    let style = style.to_ascii_lowercase();
    style.contains("italic") || style.contains("oblique")
}

/// One filled outline from a layer's `fillGeometry`, in the layer's own space.
#[derive(Debug, Clone, PartialEq)]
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
    /// Unique in its document: the key for selection and for the tree's rows.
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
    /// The visible shadows and blurs.
    pub effects: Vec<Effect>,
    pub outlines: Vec<Outline>,
    /// The layer's strokes as the filled outlines Figma saves (`strokeGeometry`), with joins, caps,
    /// and dashes applied. An inside stroke is saved twice as wide, to be clipped to the shape.
    pub stroke_outlines: Vec<Outline>,
    /// The layer's vector network as outlines (`vectorData`), which a vector keeps even with no
    /// `fillGeometry`: its regions, and its open runs, which a fill or a clip closes.
    pub network_outlines: Vec<Outline>,
    pub text: Option<Text>,
    pub clips: bool,
    /// Inside an instance: its component says where it is and how large, and an edit of it is
    /// the instance's override.
    pub in_instance: bool,
    /// Set for a layer that masks the siblings above it instead of painting.
    pub mask: Option<Mask>,
    pub blend: Blend,
    /// The blend of each fill, and of each stroke.
    pub fill_blends: Vec<Blend>,
    pub stroke_blends: Vec<Blend>,
    pub children: Vec<Self>,
}

impl Layer {
    /// Whether the strokes are the filled `stroke_outlines`: a vector's own, the lines and joins
    /// its network gives that no weight and side reproduce. Not an inside stroke. Figma saves
    /// that of a closed shape twice as wide, to be clipped to the shape, which takes a mask; and
    /// that of a vector that closes nowhere as a band half the weight, where the file's own
    /// renderer strokes the network's line at its weight, which is how it is drawn here.
    #[must_use]
    pub fn strokes_from_outlines(&self) -> bool {
        self.shape == Shape::Outlines
            && !self.stroke_outlines.is_empty()
            && self.stroke_side != StrokeSide::Inside
    }

    /// The outlines of the layer's shape: its `fillGeometry`, which holds only what is filled, or
    /// else its vector network, whose open runs a fill or a clip closes.
    #[must_use]
    pub fn shape_outlines(&self) -> &[Outline] {
        let covers = |outlines: &[Outline]| outlines.iter().any(|o| !o.commands.is_empty());
        if covers(&self.outlines) {
            &self.outlines
        } else {
            &self.network_outlines
        }
    }

    #[cfg(test)]
    pub(crate) fn for_test(id: u32) -> Self {
        Self {
            id,
            name: String::new(),
            kind: "FRAME".into(),
            shape: Shape::Rectangle,
            visible: true,
            opacity: 1.0,
            transform: Affine::IDENTITY,
            size: [0.0; 2],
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
            in_instance: false,
            mask: None,
            blend: Blend::Normal,
            fill_blends: Vec::new(),
            stroke_blends: Vec::new(),
            children: Vec::new(),
        }
    }

    /// The layer with this id, this one or one below it.
    #[must_use]
    pub fn find(&self, id: u32) -> Option<&Self> {
        if self.id == id {
            return Some(self);
        }
        self.children.iter().find_map(|child| child.find(id))
    }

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
    /// The id of the first layer read, once the page is; the rest follow in reading order.
    first_id: Option<u32>,
}

impl Page {
    pub(crate) fn first_id(&self) -> Option<u32> {
        self.first_id
    }

    #[must_use]
    pub fn layer(&self, id: u32) -> Option<&Layer> {
        self.layers.iter().find_map(|layer| layer.find(id))
    }
    pub fn find_mut(&mut self, id: u32) -> Option<&mut Layer> {
        self.layers.iter_mut().find_map(|layer| layer.find_mut(id))
    }

    #[cfg(test)]
    pub fn for_test(layers: Vec<Layer>) -> Self {
        Self {
            name: String::new(),
            layers,
            first_id: Some(0),
        }
    }

    /// Where a layer would sit in its parent if moved by `(dx, dy)` in page space, whatever its
    /// ancestors' scale or rotation.
    #[must_use]
    pub fn moved(&self, id: u32, dx: f64, dy: f64) -> Option<[f64; 2]> {
        let (layer, world) = self.with_world(id)?;
        let page_to_parent = layer
            .transform
            .inverse()
            .map(|inverse| world.then_after(&inverse))
            .and_then(|parent_to_page| parent_to_page.inverse())?;
        Some([
            layer.transform.tx + page_to_parent.a * dx + page_to_parent.c * dy,
            layer.transform.ty + page_to_parent.b * dx + page_to_parent.d * dy,
        ])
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
    pub(crate) fig: FigDocument,
    pub pages: Vec<Page>,
    next_id: u32,
    pub(crate) images: Images,
}

/// The file the document is opened from, and its images, decoded when a layer first shows them.
pub(crate) struct Images {
    file: Vec<u8>,
    /// By hash; none for one the archive does not hold or that does not decode.
    decoded: HashMap<Vec<u8>, Option<Arc<Bitmap>>>,
}

impl Images {
    pub(crate) fn file(&self) -> &[u8] {
        &self.file
    }

    /// The images of another version of the file, those already decoded kept.
    pub(crate) fn over(&self, file: Vec<u8>) -> Self {
        Self {
            file,
            decoded: self.decoded.clone(),
        }
    }
    fn load(
        &mut self,
        fig: &FigDocument,
        image: &open_pencil_fig::model::Image,
    ) -> Option<Arc<Bitmap>> {
        let hash = image.hash.as_deref()?;
        if let Some(known) = self.decoded.get(hash) {
            return known.clone();
        }
        // A pasted image can live in the document's blobs rather than in the archive.
        let bitmap = match image.data_blob.and_then(|index| fig.blob(index)) {
            Some(bytes) => Bitmap::decode(hash.to_vec(), bytes),
            None => open_pencil_fig::container::read_image(&self.file, hash)
                .ok()
                .flatten()
                .and_then(|bytes| Bitmap::decode(hash.to_vec(), &bytes)),
        }
        .map(Arc::new);
        self.decoded.insert(hash.to_vec(), bitmap.clone());
        bitmap
    }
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
    pub fn open(file: Vec<u8>) -> Result<Self, LoadError> {
        let fig = FigDocument::open(&file)?;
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
                    first_id: None,
                })
            })
            .collect::<open_pencil_fig::Result<Vec<_>>>()?;
        Ok(Self {
            fig,
            pages,
            next_id: 0,
            images: Images {
                file,
                decoded: HashMap::new(),
            },
        })
    }

    /// Reads the layers of the page at `position`, instances expanded; does nothing for a page
    /// already read.
    ///
    /// # Errors
    /// When a layer of the page cannot be read.
    pub fn load_page(&mut self, position: usize) -> Result<(), LoadError> {
        if self
            .pages
            .get(position)
            .is_none_or(|page| page.first_id.is_some())
        {
            return Ok(());
        }
        self.next_id = self.read_page(position, self.next_id)?;
        Ok(())
    }

    /// Reads a page's layers, numbered from `first_id`, and returns the id after the last.
    pub(crate) fn read_page(&mut self, position: usize, first_id: u32) -> Result<u32, LoadError> {
        let Some((layers, end)) = read_layers(&self.fig, &mut self.images, position, first_id)?
        else {
            return Ok(first_id);
        };
        let page = &mut self.pages[position];
        page.layers = layers;
        page.first_id = Some(first_id);
        Ok(end)
    }
}

/// The page's topmost layers: the page's own layer holds those shown on it.
fn roots(expansion: &open_pencil_fig::Expansion<'_>) -> Vec<OccurrenceId> {
    expansion
        .occurrences
        .keys()
        .filter(|&at| expansion.occurrences[at].parent == OccurrenceId::NONE)
        .flat_map(|root| {
            let children: Vec<OccurrenceId> = expansion.children_of(root).collect();
            if children.is_empty() {
                vec![root]
            } else {
                children
            }
        })
        .collect()
}

/// The page's occurrences in the order its layers are numbered: each before its children.
pub(crate) fn occurrences_in_order(
    expansion: &open_pencil_fig::Expansion<'_>,
) -> Vec<OccurrenceId> {
    let mut order = Vec::new();
    let mut pending = roots(expansion);
    pending.reverse();
    while let Some(at) = pending.pop() {
        order.push(at);
        let start = pending.len();
        pending.extend(expansion.children_of(at));
        pending[start..].reverse();
    }
    order
}

/// A page's layers as a file has them, numbered from `first_id`, and the id after the last.
pub(crate) fn read_layers(
    fig: &FigDocument,
    images: &mut Images,
    position: usize,
    first_id: u32,
) -> open_pencil_fig::Result<Option<(Vec<Layer>, u32)>> {
    let Some(expansion) = fig.expand_page(position) else {
        return Ok(None);
    };
    let values = fig.properties(&expansion)?;
    let mut reading = Reading {
        fig,
        expansion: &expansion,
        values: &values,
        images,
        next_id: first_id,
    };
    let layers = roots(&expansion)
        .into_iter()
        .map(|at| reading.layer(at, false))
        .collect::<open_pencil_fig::Result<Vec<_>>>()?;
    Ok(Some((layers, reading.next_id)))
}

/// What reading one page's layers takes.
struct Reading<'a, 'f> {
    fig: &'f FigDocument,
    expansion: &'a open_pencil_fig::Expansion<'f>,
    values: &'a open_pencil_fig::Properties<'f>,
    images: &'a mut Images,
    next_id: u32,
}

impl Reading<'_, '_> {
    fn layer(&mut self, at: OccurrenceId, in_instance: bool) -> open_pencil_fig::Result<Layer> {
        let fields = self.values.of(at)?;
        let id = self.next_id;
        self.next_id += 1;
        let below_instance = in_instance
            || self.expansion.occurrences[at]
                .flags
                .contains(OccurrenceFlags::INSTANCE);
        let children = self
            .expansion
            .children_of(at)
            .collect::<Vec<_>>()
            .into_iter()
            .map(|child| self.layer(child, below_instance))
            .collect::<open_pencil_fig::Result<Vec<_>>>()?;
        let mut layer = read_layer(self.fig, &fields, id, children);
        layer.in_instance = in_instance;
        let (fig, images) = (self.fig, &mut *self.images);
        let mut load = |image: &open_pencil_fig::model::Image| images.load(fig, image);
        layer.fills = fills_of(fields.fill_paints(), &mut load);
        layer.strokes = fills_of(fields.stroke_paints(), &mut load);
        layer.fill_blends = blends_of(fields.fill_paints());
        layer.stroke_blends = blends_of(fields.stroke_paints());
        Ok(layer)
    }
}

/// The outlines of a layer's `fillGeometry` or `strokeGeometry`.
fn outlines_of(
    fig: &FigDocument,
    paths: Option<&Vec<open_pencil_fig::model::Path>>,
) -> Vec<Outline> {
    paths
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
        .collect()
}

/// The outlines of a layer's vector network, drawn at the size the layer has.
fn network_outlines_of(fig: &FigDocument, fields: &NodeChange) -> Vec<Outline> {
    let Some(data) = fields.vector_data() else {
        return Vec::new();
    };
    let Some(blob) = data.vector_network_blob.and_then(|index| fig.blob(index)) else {
        return Vec::new();
    };
    // Each axis scales on its own: a straight line has no extent across it to scale.
    let axis = |drawn: Option<f64>, now: Option<f64>| match (drawn, now) {
        #[expect(
            clippy::cast_possible_truncation,
            reason = "the network is drawn in f32"
        )]
        (Some(drawn), Some(now)) if drawn > 0.0 && now > 0.0 => (now / drawn) as f32,
        _ => 1.0,
    };
    let drawn = data.normalized_size.as_ref();
    let size = fields.size();
    let scale = [
        axis(drawn.map(|v| v.x), size.map(|v| v.x)),
        axis(drawn.map(|v| v.y), size.map(|v| v.y)),
    ];
    Network::decode(blob, scale).map_or_else(Vec::new, |network| network.outlines())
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
    let outlines = outlines_of(fig, fields.fill_geometry());
    let stroke_outlines = outlines_of(fig, fields.stroke_geometry());
    let network_outlines = network_outlines_of(fig, fields);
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
        Some(_)
            if outlines.is_empty() && stroke_outlines.is_empty() && network_outlines.is_empty() =>
        {
            Shape::None
        }
        Some(_) => Shape::Outlines,
    };
    let text = (kind == Some(NodeType::Text))
        .then(|| fields.text_data())
        .flatten()
        .and_then(|data| {
            #[expect(clippy::cast_possible_truncation, reason = "font sizes are small")]
            let size = fields.font_size().unwrap_or(12.0) as f32;
            let font = fields.font_name();
            let line_height = fields.line_height().and_then(line_height_of);
            data.characters.clone().map(|characters| Text {
                characters,
                size,
                align: match fields.text_align_horizontal() {
                    Some(TextAlignHorizontal::Center) => Align::Center,
                    Some(TextAlignHorizontal::Right) => Align::Right,
                    _ => Align::Left,
                },
                family: font.map(|name| name.family.clone()).unwrap_or_default(),
                weight: font.map_or(400.0, |name| weight_of(&name.style)),
                italic: font.is_some_and(|name| italic_of(&name.style)),
                line_height,
                natural_line_height: natural_line_height_of(fields, size, line_height),
                letter_spacing: fields
                    .letter_spacing()
                    .and_then(|n| pixels_of(n, size))
                    .unwrap_or(0.0),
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
        // Read with the images, by `Reading::layer`.
        fills: Vec::new(),
        strokes: Vec::new(),
        stroke_weight: fields.stroke_weight().unwrap_or(0.0) as f32,
        stroke_side: match fields.stroke_align() {
            Some(StrokeAlign::Inside) => StrokeSide::Inside,
            Some(StrokeAlign::Outside) => StrokeSide::Outside,
            _ => StrokeSide::Center,
        },
        effects: effects_of(fields.effects()),
        outlines,
        stroke_outlines,
        network_outlines,
        text,
        clips: matches!(
            kind,
            Some(NodeType::Frame | NodeType::Symbol | NodeType::Instance | NodeType::Section)
        ) && fields.frame_mask_disabled() == Some(false)
            && fields.resize_to_fit() != Some(true),
        // Set by `Reading::layer`, which knows what is around the layer.
        in_instance: false,
        mask: (fields.mask() == Some(true)).then(|| Mask::of(fields.mask_type())),
        blend: Blend::of(fields.blend_mode()),
        // Read with the paints, by `Reading::layer`.
        fill_blends: Vec::new(),
        stroke_blends: Vec::new(),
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
            transform,
            size,
            children,
            ..Layer::for_test(id)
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
    fn moving_a_layer_covers_the_page_distance_under_a_scaled_parent() {
        let scaled = Affine {
            a: 2.0,
            d: 4.0,
            ..at(100.0, 50.0)
        };
        let mut page = Page::for_test(vec![layer(
            0,
            scaled,
            [100.0, 100.0],
            vec![layer(1, at(10.0, 10.0), [5.0, 5.0], vec![])],
        )]);
        let before = page.with_world(1).unwrap().1.apply(0.0, 0.0);
        let [tx, ty] = page.moved(1, 30.0, 40.0).unwrap();
        let moved = page.find_mut(1).unwrap();
        (moved.transform.tx, moved.transform.ty) = (tx, ty);
        let after = page.with_world(1).unwrap().1.apply(0.0, 0.0);
        assert!((after.0 - before.0 - 30.0).abs() < 1e-9);
        assert!((after.1 - before.1 - 40.0).abs() < 1e-9);
    }

    #[test]
    fn opens_a_fixture_with_layers() {
        let bytes = include_bytes!("../../../tests/fixtures/circle-text.fig");
        let mut document = Document::open(bytes.to_vec()).unwrap();
        assert!(!document.pages.is_empty());
        assert!(document.pages.iter().all(|page| page.layers.is_empty()));
        for position in 0..document.pages.len() {
            document.load_page(position).unwrap();
        }
        assert!(document.pages.iter().any(|page| !page.layers.is_empty()));
    }

    #[test]
    fn reads_a_font_style_as_a_css_weight() {
        let weights = [
            "Regular",
            "Medium",
            "Semi Bold",
            "ExtraLight",
            "Bold Italic",
            "Black",
        ]
        .map(weight_of);
        assert_eq!(weights, [400.0, 500.0, 600.0, 200.0, 700.0, 900.0]);
    }

    /// Whether the layer's shape has a closed subpath, which an inside stroke is clipped to.
    fn encloses_area(layer: &Layer) -> bool {
        layer
            .shape_outlines()
            .iter()
            .any(|o| o.commands.contains(&PathCommand::Close))
    }

    fn parent_of<'a>(layers: &'a [Layer], name: &str) -> Option<&'a Layer> {
        layers.iter().find_map(|layer| {
            if layer.children.iter().any(|child| child.name == name) {
                Some(layer)
            } else {
                parent_of(&layer.children, name)
            }
        })
    }

    #[test]
    fn a_frame_clips_only_when_the_file_says_its_mask_is_enabled() {
        let bytes = include_bytes!("../../../tests/fixtures/gold-preview.fig");
        let mut document = Document::open(bytes.to_vec()).unwrap();
        document.load_page(0).unwrap();
        let layers = &document.pages[0].layers;
        // The logo's rings reach past the frame that holds them, and are drawn whole.
        let frame = parent_of(layers, "Ellipse 135").unwrap();
        assert!(!frame.clips);
        // The page's own frame has its mask enabled.
        assert!(layers[0].clips);
    }

    fn all_layers(layers: &[Layer]) -> Vec<&Layer> {
        layers
            .iter()
            .flat_map(|layer| std::iter::once(layer).chain(all_layers(&layer.children)))
            .collect()
    }

    #[test]
    fn reads_strokes_gradients_and_type_metrics_of_a_design() {
        let bytes = include_bytes!("../../../tests/fixtures/gold-preview.fig");
        let mut document = Document::open(bytes.to_vec()).unwrap();
        document.load_page(0).unwrap();
        let layers = all_layers(&document.pages[0].layers);
        // A stroke-only icon is a vector with the stroke Figma saved for it and no fill paint.
        assert!(
            layers.iter().any(|l| {
                l.strokes_from_outlines() && l.fills.is_empty() && !l.strokes.is_empty()
            })
        );
        // An inside stroke is never drawn from the outline saved for it.
        assert!(
            layers
                .iter()
                .all(|l| { l.stroke_side != StrokeSide::Inside || !l.strokes_from_outlines() })
        );
        // A vector with no fill geometry has its shape in its network, which a clip or a fill
        // takes; one that closes nowhere has no inside to clip to.
        assert!(layers.iter().any(|l| {
            l.stroke_side == StrokeSide::Inside
                && l.outlines.iter().all(|o| o.commands.is_empty())
                && !l.network_outlines.is_empty()
                && l.shape_outlines() == l.network_outlines
                && !encloses_area(l)
        }));
        // A closed shape does have one.
        assert!(layers.iter().any(|l| {
            l.stroke_side == StrokeSide::Inside && l.shape == Shape::Outlines && encloses_area(l)
        }));
        let headings: Vec<_> = layers
            .iter()
            .filter_map(|l| l.text.as_ref())
            .filter(|t| t.size >= 48.0)
            .collect();
        assert!(!headings.is_empty());
        assert!(headings.iter().all(|t| t.weight >= 600.0));
        // Set in Inter, whose own line height Figma laid out as 1.21 per em.
        assert!(headings.iter().all(|t| t.family == "Inter" && !t.italic));
        assert!(
            headings
                .iter()
                .filter_map(|t| t.natural_line_height)
                .any(|em| (em - 1.21).abs() < 0.02)
        );
        assert!(layers.iter().any(|l| {
            l.text
                .as_ref()
                .is_some_and(|t| t.line_height == Some(LineHeight::OfFont(100.0)))
        }));
        // The badges' avatars are images of the archive, decoded once each.
        let avatars: HashMap<_, _> = layers
            .iter()
            .flat_map(|l| &l.fills)
            .filter_map(|fill| match fill {
                Fill::Image(image) => Some((&image.bitmap.hash, image.bitmap.size())),
                _ => None,
            })
            .collect();
        assert_eq!(avatars.len(), 3);
        assert!(avatars.values().all(|&[w, h]| w > 1.0 && h > 1.0));
        // A group blurs its children by a radius of 200, a sigma of 86.
        assert!(layers.iter().any(|l| {
            l.effects
                .iter()
                .any(|e| matches!(e, Effect::LayerBlur(sigma) if (sigma - 86.0).abs() < 1e-3))
        }));
        // A thumb casts one drop shadow and two inner ones.
        assert!(layers.iter().any(|l| {
            let inner = |e: &&Effect| matches!(e, Effect::InnerShadow(_));
            l.effects.len() == 3 && l.effects.iter().filter(inner).count() == 2
        }));
    }
}
