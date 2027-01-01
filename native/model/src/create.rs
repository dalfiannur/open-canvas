//! Making a new layer: a record for it in the file, and the layer as read from it.

use crate::{
    boolean::BooleanOp,
    document::{Document, Layer, Page, read_layers},
    duplicate::{free_cell, placed},
    flatten::Geometry,
    layout::{Direction, Measure, Place},
    remove::Refusal,
    save::NewRecord,
};

/// What a new shape measures where no size is drawn for it.
const SIZE: [f64; 2] = [100.0, 100.0];
/// What a new text measures until fonts say otherwise.
const TEXT_SIZE: [f64; 2] = [25.0, 15.0];

/// A kind of layer that can be made.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NewLayer {
    Frame,
    Rectangle,
    Ellipse,
    Text,
    /// A frame sized to what it holds, made by grouping layers.
    Group,
    Line,
    Polygon,
    Star,
    /// A boolean operation, made by combining layers, painted as the layer of this GUID is.
    Boolean {
        op: BooleanOp,
        paints: u64,
    },
    /// A vector, made by flattening layers: painted as one layer is, and otherwise looking as
    /// another does, which may be the same.
    Vector {
        paints: u64,
        look: u64,
    },
}

impl NewLayer {
    #[must_use]
    pub fn label(self) -> &'static str {
        match self {
            Self::Frame => "Frame",
            Self::Rectangle => "Rectangle",
            Self::Ellipse => "Ellipse",
            Self::Text => "Text",
            Self::Group => "Group",
            Self::Line => "Line",
            Self::Polygon => "Polygon",
            Self::Star => "Star",
            Self::Boolean { op, .. } => op.label(),
            Self::Vector { .. } => "Vector",
        }
    }
}

impl Document {
    /// A new layer of a page, to be put on top of what `parent` holds, or of the page. It stands
    /// at `origin` there with `size`, or else with that of its kind: a text then takes the size of
    /// its characters. In a grid it takes the first cell left empty, and in a full one it stays
    /// where it is made.
    ///
    /// # Errors
    /// Why no layer can be made there.
    pub fn create(
        &mut self,
        page: usize,
        parent: Option<u32>,
        kind: NewLayer,
        origin: [f64; 2],
        size: Option<[f64; 2]>,
        measure: &mut dyn Measure,
    ) -> Result<Layer, Refusal> {
        self.create_standing(page, parent, kind, origin, size, None, 0.0, None, measure)
    }

    /// [`Document::create`] for a line from one point to another of what `parent` holds, or of
    /// the page.
    ///
    /// # Errors
    /// Why no layer can be made there.
    pub fn create_line(
        &mut self,
        page: usize,
        parent: Option<u32>,
        [from, to]: [[f64; 2]; 2],
        measure: &mut dyn Measure,
    ) -> Result<Layer, Refusal> {
        let [dx, dy] = [to[0] - from[0], to[1] - from[1]];
        let size = Some([dx.hypot(dy).round().max(1.0), 0.0]);
        let turn = dy.atan2(dx);
        self.create_standing(
            page,
            parent,
            NewLayer::Line,
            from,
            size,
            None,
            turn,
            None,
            measure,
        )
    }

    /// [`Document::create`], standing in the parent's layout as `standing` does rather than in
    /// a place of its own.
    #[expect(clippy::too_many_arguments, reason = "what a new record is made of")]
    pub(crate) fn create_standing(
        &mut self,
        page: usize,
        parent: Option<u32>,
        kind: NewLayer,
        origin: [f64; 2],
        size: Option<[f64; 2]>,
        standing: Option<Place>,
        // Clockwise from the page's across, in radians.
        turn: f64,
        // The outline of a vector, which also says where it is.
        geometry: Option<&Geometry>,
        measure: &mut dyn Measure,
    ) -> Result<Layer, Refusal> {
        let failed = |error: &dyn std::fmt::Display| Refusal::Failed(error.to_string());
        let missing = || Refusal::Failed("there is no such layer".into());
        // A parent an undo brought back since a save is not in the file yet.
        self.restore_file().map_err(|error| failed(&error))?;
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let (record, cell, absolute) = match parent {
            Some(id) => {
                let holder = shown.layer(id).ok_or_else(missing)?;
                if holder.in_instance || holder.kind == "Instance" {
                    return Err(Refusal::InsideInstance);
                }
                let grid = holder
                    .stack
                    .as_deref()
                    .filter(|stack| stack.direction == Direction::Grid);
                let cell = grid.and_then(|stack| free_cell(holder, stack, &[]));
                let full = grid.is_some() && cell.is_none();
                let (cell, absolute) = match standing {
                    Some(place) => (
                        place.cell.map(|cell| [cell.row, cell.column]),
                        holder.stack.is_some() && place.absolute,
                    ),
                    None => (cell, full),
                };
                (self.fig.index.find(holder.guid), cell, absolute)
            }
            None => (self.page_record(page), None, false),
        };
        let record = record.ok_or(Refusal::Failed("the file has no such layer".into()))?;
        let auto_size = kind == NewLayer::Text && size.is_none();
        let kept = geometry.and_then(|geometry| geometry.name.clone());
        let name = kept.unwrap_or_else(|| match kind {
            // As Figma names a text and a boolean operation.
            NewLayer::Text | NewLayer::Boolean { .. } => kind.label().to_owned(),
            _ => format!("{} {}", kind.label(), next_number(shown, kind.label())),
        });
        let guid = self
            .add_layer_record(
                record,
                &NewRecord {
                    kind,
                    name: &name,
                    origin,
                    size: size.unwrap_or(match kind {
                        NewLayer::Text => TEXT_SIZE,
                        NewLayer::Line => [SIZE[0], 0.0],
                        _ => SIZE,
                    }),
                    turn,
                    auto_size,
                    cell,
                    absolute,
                    geometry,
                },
            )
            .map_err(|error| failed(&error))?;
        let canvas = self.pages[page].guid;
        let ids = self.pages[page]
            .ids_mut()
            .ok_or(Refusal::Failed("the page is not read".into()))?;
        let (read, _) = read_layers(&self.fig, &mut self.images, canvas, ids, &mut self.next_id)
            .map_err(|error| failed(&error))?
            .ok_or(Refusal::Failed("the page cannot be read".into()))?;
        let mut layer = read
            .iter()
            .find_map(|layer| placed(layer, guid))
            .cloned()
            .ok_or(Refusal::Failed("the new layer cannot be read back".into()))?;
        if auto_size && let Some(size) = measure.text(&layer, None) {
            layer.size = size;
        }
        Ok(layer)
    }
}

/// The number after the highest a layer of the page is named `label` with.
fn next_number(page: &Page, label: &str) -> u32 {
    fn highest(layers: &[Layer], label: &str) -> u32 {
        layers
            .iter()
            .map(|layer| {
                let own = layer
                    .name
                    .strip_prefix(label)
                    .and_then(|rest| rest.strip_prefix(' '))
                    .and_then(|number| number.parse().ok())
                    .unwrap_or(0);
                own.max(highest(&layer.children, label))
            })
            .max()
            .unwrap_or(0)
    }
    highest(&page.layers, label).saturating_add(1)
}
