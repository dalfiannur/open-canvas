//! An opened `.fig` file as an owned tree the window can edit: the pages of the Rust reader, each
//! layer with the values the canvas and the panels show.

use std::{
    collections::{HashMap, HashSet},
    fmt,
    hash::{DefaultHasher, Hash, Hasher},
    sync::Arc,
};

use open_pencil_fig::{
    Document as FigDocument,
    expand::{OccurrenceFlags, OccurrenceId},
    model::{Matrix, NodeChange, NodeType, StrokeAlign, Vector},
};

use crate::bitmap::Bitmap;
use crate::boolean::{self, BooleanOp};
use crate::compose::{Blend, Mask};
use crate::grids::{LayoutGrid, grids_of};
use crate::history::PaintList;
use crate::layout::{Place, Stack, fits_children, place_of, stack_of};
use crate::network::Network;
use crate::pages::background_of;
use crate::paint::{Effect, Fill, Hidden, Rgba, effects_of, every_paint, split};
use crate::props::{Binding, Componentry, bindings_of, componentry_of};
use crate::regular::{POINTS, Regular, STAR_INNER};
use crate::save::Dropped;
use crate::styles::{Keys, Links, Style, follow, library_of, read_styles};
use crate::text::Text;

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
    /// The GUID of the record the layer is read from.
    pub(crate) guid: u64,
    /// Unique in its document: the key for selection and for the tree's rows.
    pub id: u32,
    pub name: String,
    pub kind: String,
    pub shape: Shape,
    /// The numbers the shape is drawn from, for a polygon, a star, or a line that follow them.
    pub regular: Option<Regular>,
    pub visible: bool,
    pub opacity: f32,
    pub transform: Affine,
    pub size: [f64; 2],
    /// The size the saved outlines were made at.
    pub drawn: [f64; 2],
    /// Whether the outlines are of an ellipse with nothing cut from it, which its size alone
    /// draws.
    pub full_ellipse: bool,
    pub corner_radii: [f32; 4],
    /// What a component, a set of variants, or an instance says of component properties.
    pub props: Option<Box<Componentry>>,
    /// What of the layer the properties of a component around it decide.
    pub bindings: Vec<Binding>,
    /// The layout guides of a frame, each with whether it shows.
    pub grids: Vec<(LayoutGrid, bool)>,
    /// The styles the fills, strokes, text, effects, and guides follow.
    pub styles: Links,
    /// The scales of the instances the layer is inside, innermost first, which multiply the
    /// lengths a style gives it; none where no instance it is in is scaled.
    pub(crate) scales: Option<Arc<[f32]>>,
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
    /// The auto layout settings of a frame that stacks its children.
    pub stack: Option<Box<Stack>>,
    /// How the layer sits in its parent's layout.
    pub place: Place,
    /// A group, sized to its children; a boolean operation is one, sized to its result.
    pub fits_children: bool,
    /// For a boolean operation, which: its outline is that of its children put through it.
    pub boolean: Option<BooleanOp>,
    pub clips: bool,
    /// Inside an instance: its component says where it is and how large, and an edit of it is
    /// the instance's override.
    pub in_instance: bool,
    /// The GUID of the component an instance places.
    pub component: Option<u64>,
    /// Set for a layer that masks the siblings above it instead of painting.
    pub mask: Option<Mask>,
    pub blend: Blend,
    /// The blend of each fill, and of each stroke.
    pub fill_blends: Vec<Blend>,
    pub stroke_blends: Vec<Blend>,
    /// The paints and effects that are switched off.
    pub hidden: Hidden,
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
            && !self.reshaped()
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
            guid: 0,
            id,
            name: String::new(),
            kind: "FRAME".into(),
            shape: Shape::Rectangle,
            regular: None,
            visible: true,
            opacity: 1.0,
            transform: Affine::IDENTITY,
            size: [0.0; 2],
            drawn: [0.0; 2],
            full_ellipse: false,
            corner_radii: [0.0; 4],
            styles: Links::default(),
            grids: Vec::new(),
            props: None,
            bindings: Vec::new(),
            scales: None,
            fills: Vec::new(),
            strokes: Vec::new(),
            stroke_weight: 0.0,
            stroke_side: StrokeSide::Center,
            effects: Vec::new(),
            outlines: Vec::new(),
            stroke_outlines: Vec::new(),
            network_outlines: Vec::new(),
            text: None,
            stack: None,
            place: Place::default(),
            fits_children: false,
            boolean: None,
            clips: false,
            in_instance: false,
            component: None,
            mask: None,
            blend: Blend::Normal,
            fill_blends: Vec::new(),
            stroke_blends: Vec::new(),
            hidden: Hidden::default(),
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

/// The list of a page's layers that `parent` holds, or the page's own.
pub(crate) fn children_mut(page: &mut Page, parent: Option<u32>) -> Option<&mut Vec<Layer>> {
    match parent {
        Some(parent) => page.find_mut(parent).map(|parent| &mut parent.children),
        None => Some(&mut page.layers),
    }
}

/// The list holding the layer with this id, and where it is in it.
pub(crate) fn siblings_mut(layers: &mut Vec<Layer>, id: u32) -> Option<(&mut Vec<Layer>, usize)> {
    if let Some(at) = layers.iter().position(|layer| layer.id == id) {
        return Some((layers, at));
    }
    layers
        .iter_mut()
        .find_map(|layer| siblings_mut(&mut layer.children, id))
}

#[derive(Debug, Clone)]
pub struct Page {
    /// The GUID of its record.
    pub(crate) guid: u64,
    pub name: String,
    /// What its canvas is painted, where it says.
    pub background: Option<Rgba>,
    /// The canvas a file keeps what it takes from libraries on, which is no page to show.
    pub internal: bool,
    /// Deleted: it keeps its place among the pages, for the history to bring back.
    pub removed: bool,
    /// Where it comes among the pages, compared as text.
    pub(crate) position: Vec<u8>,
    pub layers: Vec<Layer>,
    /// The styles of the file, on the page that keeps them: [`Document::library_page`].
    pub(crate) styles: Vec<Style>,
    /// The ids given to the page's layers, once it is read.
    ids: Option<LayerIds>,
    /// The page's outermost main components as they were last read, which tells whether their
    /// instances show them as they are now.
    pub(crate) components: Vec<Layer>,
}

impl Page {
    /// Whether it is one to show: neither deleted nor a library's canvas.
    #[must_use]
    pub fn listed(&self) -> bool {
        !self.internal && !self.removed
    }

    /// A page without layers, read with `ids`, or else to be read when it is shown.
    pub(crate) fn new(
        guid: u64,
        name: String,
        background: Option<Rgba>,
        position: Vec<u8>,
        ids: Option<LayerIds>,
    ) -> Self {
        Self {
            guid,
            name,
            background,
            internal: false,
            removed: false,
            position,
            layers: Vec::new(),
            styles: Vec::new(),
            ids,
            components: Vec::new(),
        }
    }

    /// Takes these layers, just read with these ids, as the page's.
    pub(crate) fn take(&mut self, layers: Vec<Layer>, ids: LayerIds) {
        self.components = crate::components::main_components(&layers)
            .into_iter()
            .cloned()
            .collect();
        self.layers = layers;
        self.ids = Some(ids);
    }

    pub(crate) fn ids(&self) -> Option<&LayerIds> {
        self.ids.as_ref()
    }

    pub(crate) fn ids_mut(&mut self) -> Option<&mut LayerIds> {
        self.ids.as_mut()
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
            guid: 0,
            name: String::new(),
            background: None,
            internal: false,
            removed: false,
            position: Vec::new(),
            layers,
            styles: Vec::new(),
            ids: Some(LayerIds::default()),
            components: Vec::new(),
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

    /// The layer holding the one with this id; none for a layer on the page itself.
    #[must_use]
    pub fn parent_of(&self, id: u32) -> Option<&Layer> {
        fn walk(layers: &[Layer], id: u32) -> Option<&Layer> {
            layers.iter().find_map(|layer| {
                if layer.children.iter().any(|child| child.id == id) {
                    return Some(layer);
                }
                walk(&layer.children, id)
            })
        }
        walk(&self.layers, id)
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
    pub(crate) next_id: u32,
    pub(crate) images: Images,
    /// The records saving has left out of the file, of layers and pages, which an undo puts
    /// back.
    pub(crate) dropped: Dropped,
    /// Whether records were added to `fig` that the file in `images` does not have.
    pub(crate) grown: bool,
    /// The session of the GUIDs given to copies, and how many it has given.
    pub(crate) minted: Option<(u32, u32)>,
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
    pub(crate) fn load(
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
                let canvas = fig.record(record)?;
                Ok(Page {
                    guid: fig.index.records[record].guid,
                    name: canvas
                        .name()
                        .cloned()
                        .unwrap_or_else(|| format!("Page {}", position + 1)),
                    background: background_of(&canvas),
                    internal: canvas.internal_only() == Some(true),
                    removed: false,
                    position: fig.message[fig.index.records[record].position.range()].to_vec(),
                    layers: Vec::new(),
                    styles: Vec::new(),
                    ids: None,
                    components: Vec::new(),
                })
            })
            .collect::<open_pencil_fig::Result<Vec<_>>>()?;
        let mut pages = pages;
        let mut images = Images {
            file,
            decoded: HashMap::new(),
        };
        let styles = read_styles(&fig, &mut images)?;
        let library = library_of(&pages);
        if let Some(page) = pages.get_mut(library) {
            page.styles = styles;
        }
        Ok(Self {
            fig,
            pages,
            next_id: 0,
            images,
            dropped: Dropped::new(),
            grown: false,
            minted: None,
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
            .is_none_or(|page| page.ids.is_some())
        {
            return Ok(());
        }
        self.read_page(position)
    }

    /// Reads a page's layers, each keeping the id it had when the page was last read.
    pub(crate) fn read_page(&mut self, position: usize) -> Result<(), LoadError> {
        let mut ids = self.pages[position].ids.take().unwrap_or_default();
        let read = read_layers(
            &self.fig,
            &mut self.images,
            self.pages[position].guid,
            &mut ids,
            &mut self.next_id,
        );
        let page = &mut self.pages[position];
        match read {
            Ok(Some((layers, _))) => {
                page.take(layers, ids);
                self.follow_styles(position);
            }
            Ok(None) => page.ids = Some(ids),
            Err(error) => {
                page.ids = Some(ids);
                return Err(error.into());
            }
        }
        Ok(())
    }
}

impl Document {
    /// Gives the layers of a page just read the values of the styles the window has edited
    /// since the file was written, which the reading does not have.
    pub(crate) fn follow_styles(&mut self, position: usize) {
        let library = self.library_page();
        let mut edited = Vec::new();
        for style in &self.pages[library].styles {
            let fig = &self.fig;
            let filed = fig.index.find(style.guid).and_then(|at| {
                let fields = fig.record(at).ok()?;
                Style::read(fig, &mut self.images, at, &fields)
            });
            if !filed.is_some_and(|filed| style.says(&filed)) {
                edited.push(style.clone());
            }
        }
        if edited.is_empty() {
            return;
        }
        let page = &mut self.pages[position];
        for layer in page.layers.iter_mut().chain(&mut page.components) {
            follow(layer, &edited);
        }
    }
}

/// The id of each of a page's layers, by the records that lead to it, which saving keeps: a
/// layer read again is the same layer, wherever among its siblings it has moved to.
#[derive(Debug, Clone, Default)]
pub(crate) struct LayerIds(HashMap<u64, u32>);

/// The page's topmost layers: the page's own layer holds those shown on it.
fn roots(expansion: &open_pencil_fig::Expansion<'_>) -> Vec<OccurrenceId> {
    expansion
        .occurrences
        .keys()
        .filter(|&at| expansion.occurrences[at].parent == OccurrenceId::NONE)
        .flat_map(|page| expansion.children_of(page))
        .collect()
}

/// Where each layer read is in the expansion, by id.
pub(crate) type Occurrences = HashMap<u32, OccurrenceId>;

/// The layers of the page of the record `page` as a file has them, with the ids `ids` gives
/// them, those it does not know numbered from `next_id`, and where each is in the expansion.
/// None where the file has no such page.
pub(crate) fn read_layers(
    fig: &FigDocument,
    images: &mut Images,
    page: u64,
    ids: &mut LayerIds,
    next_id: &mut u32,
) -> open_pencil_fig::Result<Option<(Vec<Layer>, Occurrences)>> {
    let position = fig
        .index
        .pages
        .iter()
        .position(|&record| fig.index.records[record].guid == page);
    let Some(expansion) = position.and_then(|position| fig.expand_page(position)) else {
        return Ok(None);
    };
    let values = fig.properties(&expansion)?;
    let keys = Keys::read(fig)?;
    let mut reading = Reading {
        keys: &keys,
        fig,
        expansion: &expansion,
        values: &values,
        images,
        ids,
        next_id,
        taken: HashSet::new(),
        occurrences: HashMap::new(),
    };
    let layers = roots(&expansion)
        .into_iter()
        .map(|at| reading.layer(at, false, 0, None))
        .collect::<open_pencil_fig::Result<Vec<_>>>()?;
    Ok(Some((layers, reading.occurrences)))
}

/// What reading one page's layers takes.
struct Reading<'a, 'f> {
    fig: &'f FigDocument,
    expansion: &'a open_pencil_fig::Expansion<'f>,
    values: &'a open_pencil_fig::Properties<'f>,
    keys: &'a Keys,
    images: &'a mut Images,
    ids: &'a mut LayerIds,
    next_id: &'a mut u32,
    /// The ids already given in this reading.
    taken: HashSet<u32>,
    occurrences: Occurrences,
}

impl Reading<'_, '_> {
    /// The id of the occurrence `at`, whose records lead to `key`.
    fn id(&mut self, at: OccurrenceId, key: u64) -> u32 {
        let known = self.ids.0.get(&key).filter(|id| !self.taken.contains(id));
        let id = known.copied().unwrap_or_else(|| {
            let id = *self.next_id;
            *self.next_id += 1;
            self.ids.0.insert(key, id);
            id
        });
        self.taken.insert(id);
        self.occurrences.insert(id, at);
        id
    }

    fn layer(
        &mut self,
        at: OccurrenceId,
        in_instance: bool,
        parent_key: u64,
        scales: Option<&Arc<[f32]>>,
    ) -> open_pencil_fig::Result<Layer> {
        let fields = self.values.of(at)?;
        let record = self.expansion.occurrences[at].record;
        // A layer outside instances is its record wherever it moves to; what an instance holds
        // is the path to it from the instance.
        let mut hasher = DefaultHasher::new();
        let from = if in_instance { parent_key } else { 0 };
        (from, self.fig.index.records[record].guid).hash(&mut hasher);
        let key = hasher.finish();
        let id = self.id(at, key);
        let below_instance = in_instance
            || self.expansion.occurrences[at]
                .flags
                .contains(OccurrenceFlags::INSTANCE);
        // What an instance holds is scaled by it, and by those around it.
        let scale = self.fig.index.records[record].scale;
        let held = if self.expansion.occurrences[at]
            .flags
            .contains(OccurrenceFlags::INSTANCE)
            && scale.to_bits() != 1.0_f32.to_bits()
        {
            Some(
                std::iter::once(scale)
                    .chain(scales.into_iter().flat_map(|scales| scales.iter().copied()))
                    .collect(),
            )
        } else {
            scales.cloned()
        };
        let children = self
            .expansion
            .children_of(at)
            .collect::<Vec<_>>()
            .into_iter()
            .map(|child| self.layer(child, below_instance, key, held.as_ref()))
            .collect::<open_pencil_fig::Result<Vec<_>>>()?;
        let mut layer = read_layer(self.fig, &fields, id, children);
        layer.guid = self.fig.index.records[record].guid;
        layer.in_instance = in_instance;
        layer.scales = scales.cloned();
        let occurrence = &self.expansion.occurrences[at];
        layer.component = (occurrence.flags.contains(OccurrenceFlags::INSTANCE)
            && occurrence.expands != open_pencil_fig::index::NO_GUID)
            .then_some(occurrence.expands);
        let (fig, images) = (self.fig, &mut *self.images);
        let named = |reference| self.keys.resolve(fig, reference);
        layer.styles = Links {
            fill: named(fields.style_id_for_fill()),
            stroke: named(fields.style_id_for_stroke_fill()),
            text: layer
                .text
                .as_ref()
                .and_then(|_| named(fields.style_id_for_text())),
            effect: named(fields.style_id_for_effect()),
            grid: named(fields.style_id_for_grid()),
        };
        let mut load = |image: &open_pencil_fig::model::Image| images.load(fig, image);
        for list in [PaintList::Fills, PaintList::Strokes] {
            let paints = match list {
                PaintList::Fills => fields.fill_paints(),
                PaintList::Strokes => fields.stroke_paints(),
            };
            list.set_entries(&mut layer, every_paint(paints, &mut load));
        }
        // Its operands are read already, the innermost first.
        boolean::refresh(&mut layer);
        Ok(layer)
    }
}

/// Whether an ellipse has no sweep or hole cut from it.
fn whole(fields: &NodeChange) -> bool {
    fields.arc_data().is_none_or(|arc| {
        let sweep = arc.ending_angle.unwrap_or(0.0) - arc.starting_angle.unwrap_or(0.0);
        (sweep.abs() - std::f64::consts::TAU).abs() < 1e-3
            && arc.inner_radius.unwrap_or(0.0).abs() < 1e-6
    })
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
    // A rounded polygon or star is drawn only by the outlines the file saves.
    let sharp = corner_radii.iter().all(|&radius| radius <= 0.0);
    let points = |unset: u32| {
        fields
            .count()
            .unwrap_or(unset)
            .clamp(*POINTS.start(), *POINTS.end())
    };
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a .fig file holds a ratio as f32"
    )]
    let regular = match kind {
        Some(NodeType::RegularPolygon) if sharp => Some(Regular::Polygon { sides: points(3) }),
        Some(NodeType::Star) if sharp => Some(Regular::Star {
            points: points(5),
            inner: fields
                .star_inner_scale()
                .map_or(STAR_INNER, |inner| inner as f32),
        }),
        // A line the file has drawn keeps its caps and dashes.
        Some(NodeType::Line) if outlines.is_empty() && stroke_outlines.is_empty() => {
            Some(Regular::Line)
        }
        _ => None,
    };
    let outlines = match regular {
        Some(shape) if outlines.is_empty() => vec![shape.outline(size)],
        _ => outlines,
    };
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
        .then(|| Text::read(fields))
        .flatten();
    let (effects, hidden_effects) = split(effects_of(fields.effects()));
    #[expect(clippy::cast_possible_truncation, reason = "opacity is 0..=1")]
    Layer {
        // Set by `Reading::layer`, which knows the occurrence.
        guid: 0,
        id,
        name: fields.name().cloned().unwrap_or_default(),
        kind: kind
            .as_ref()
            .map_or_else(|| "NONE".into(), |k| format!("{k:?}")),
        shape,
        regular,
        visible: fields.visible().unwrap_or(true),
        opacity: fields.opacity().unwrap_or(1.0) as f32,
        transform: fields
            .transform()
            .map_or(Affine::IDENTITY, Affine::from_matrix),
        size,
        drawn: size,
        full_ellipse: kind == Some(NodeType::Ellipse) && whole(fields),
        corner_radii,
        props: componentry_of(fields),
        bindings: bindings_of(fields),
        grids: grids_of(fields.layout_grids()),
        // Read by `Reading::layer`, which knows the file's styles.
        styles: Links::default(),
        scales: None,
        // Read with the images, by `Reading::layer`.
        fills: Vec::new(),
        strokes: Vec::new(),
        stroke_weight: fields.stroke_weight().unwrap_or(0.0) as f32,
        stroke_side: match fields.stroke_align() {
            Some(StrokeAlign::Inside) => StrokeSide::Inside,
            Some(StrokeAlign::Outside) => StrokeSide::Outside,
            _ => StrokeSide::Center,
        },
        effects,
        outlines,
        stroke_outlines,
        network_outlines,
        text,
        stack: stack_of(fields),
        place: place_of(fields),
        fits_children: fits_children(fields),
        boolean: (kind == Some(NodeType::BooleanOperation)).then(|| BooleanOp::read(fields)),
        clips: matches!(
            kind,
            Some(NodeType::Frame | NodeType::Symbol | NodeType::Instance | NodeType::Section)
        ) && fields.frame_mask_disabled() == Some(false)
            && fields.resize_to_fit() != Some(true),
        // Set by `Reading::layer`, which knows what is around the layer.
        in_instance: false,
        component: None,
        mask: (fields.mask() == Some(true)).then(|| Mask::of(fields.mask_type())),
        blend: Blend::of(fields.blend_mode()),
        // Read with the paints, by `Reading::layer`.
        fill_blends: Vec::new(),
        stroke_blends: Vec::new(),
        hidden: Hidden {
            effects: hidden_effects,
            ..Hidden::default()
        },
        children,
    }
}

const COMMAND_CLOSE: u8 = 0;
const COMMAND_MOVE: u8 = 1;
const COMMAND_LINE: u8 = 2;
const COMMAND_QUAD: u8 = 3;
const COMMAND_CUBIC: u8 = 4;

/// The blob [`decode_commands`] reads.
pub(crate) fn encode_commands(commands: &[PathCommand]) -> Vec<u8> {
    let mut blob = Vec::new();
    let mut put = |command: u8, points: &[[f32; 2]]| {
        blob.push(command);
        for point in points {
            blob.extend(point.map(f32::to_le_bytes).as_flattened());
        }
    };
    for command in commands {
        match *command {
            PathCommand::Move(to) => put(COMMAND_MOVE, &[to]),
            PathCommand::Line(to) => put(COMMAND_LINE, &[to]),
            PathCommand::Cubic(first, second, to) => put(COMMAND_CUBIC, &[first, second, to]),
            PathCommand::Close => put(COMMAND_CLOSE, &[]),
        }
    }
    blob
}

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
    use crate::text::LineHeight;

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
        assert!(headings.iter().all(|t| t.font.weight >= 600.0));
        // Set in Inter, whose own line height Figma laid out as 1.21 per em.
        assert!(
            headings
                .iter()
                .all(|t| t.font.family == "Inter" && !t.font.italic)
        );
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
        // A group blurs its children by a radius of 200.
        assert!(layers.iter().any(|l| {
            l.effects
                .iter()
                .any(|e| matches!(e, Effect::LayerBlur(radius) if (radius - 200.0).abs() < 1e-3))
        }));
        // A thumb casts one drop shadow and two inner ones.
        assert!(layers.iter().any(|l| {
            let inner = |e: &&Effect| matches!(e, Effect::InnerShadow(_));
            l.effects.len() == 3 && l.effects.iter().filter(inner).count() == 2
        }));
    }
}
