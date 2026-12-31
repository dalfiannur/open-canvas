//! Main components and their instances: what can be made a component, a new instance of one,
//! an instance made a frame of its own, and showing an edit of a component in its instances.

use std::collections::{HashMap, HashSet};

use open_pencil_fig::index::{NO_GUID, RecordId};

use crate::{
    clipboard::places_of,
    document::{Document, Layer, Page, read_layers, siblings_mut},
    duplicate::placed,
    history::{History, differences},
    remove::{Refusal, placed_by, records_of, records_under},
    save::SaveError,
};

/// A main component of the file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Component {
    pub guid: u64,
    pub name: String,
    /// The page it stands on.
    pub page: usize,
}

impl Document {
    /// The main components of the file's pages, as they stand, but those `history` deleted.
    #[must_use]
    pub fn components(&self, history: &History) -> Vec<Component> {
        let index = &self.fig.index;
        let deleted = self.deleted(history);
        (0..index.records.len())
            .map(RecordId::from)
            .filter_map(|at| {
                let record = &index.records[at];
                if record.ty != index.ids.symbol || deleted.contains(&record.guid) {
                    return None;
                }
                let page = self.page_of(at)?;
                let shown = self.pages.get(page)?;
                if shown.internal {
                    return None;
                }
                let name = self.fig.record(at).ok()?.name()?.clone();
                Some(Component {
                    guid: record.guid,
                    name,
                    page,
                })
            })
            .collect()
    }

    /// The page the record of this GUID stands on.
    #[must_use]
    pub fn home_of(&self, guid: u64) -> Option<usize> {
        self.page_of(self.fig.index.find(guid)?)
    }

    fn page_of(&self, mut record: RecordId) -> Option<usize> {
        let index = &self.fig.index;
        // As deep as records could nest, should parents go round.
        for _ in 0..index.records.len() {
            if index.pages.contains(&record) {
                let guid = index.records[record].guid;
                return self
                    .pages
                    .iter()
                    .position(|page| page.guid == guid && !page.removed);
            }
            record = index.find(index.records[record].parent)?;
        }
        None
    }

    /// The id of the layer of this GUID on a page that is read, outside instances.
    #[must_use]
    pub fn layer_of(&self, page: usize, guid: u64) -> Option<u32> {
        self.pages
            .get(page)?
            .layers
            .iter()
            .find_map(|layer| placed(layer, guid))
            .map(|layer| layer.id)
    }

    /// The GUIDs of the records of the layers `history` has deleted.
    fn deleted(&self, history: &History) -> HashSet<u64> {
        let index = &self.fig.index;
        history
            .removed()
            .flat_map(|layer| records_of(index, layer))
            .map(|record| index.records[record].guid)
            .collect()
    }

    /// Whether layers of a page can be made a main component.
    ///
    /// # Errors
    /// Why they cannot.
    pub fn componentable(&self, page: usize, ids: &[u32]) -> Result<(), Refusal> {
        fn holds_component(layer: &Layer) -> bool {
            layer
                .children
                .iter()
                .any(|child| child.kind == "Symbol" || holds_component(child))
        }
        let shown = self.pages.get(page).ok_or_else(missing_layer)?;
        for &id in ids {
            let layer = shown.layer(id).ok_or_else(missing_layer)?;
            if layer.in_instance {
                return Err(Refusal::InsideInstance);
            }
            if layer.kind == "Symbol" {
                return Err(Refusal::AlreadyComponent(layer.name.clone()));
            }
            if holds_component(layer) || holders(shown, shown.parent_of(id)).next().is_some() {
                return Err(Refusal::ComponentInComponent(layer.name.clone()));
            }
        }
        Ok(())
    }

    /// A new instance of the component of this GUID, ready to be put on top of what `parent`
    /// holds, or of the page, at `origin` there. [`History::append`] puts it there.
    ///
    /// # Errors
    /// Why none can be placed there.
    pub fn instantiate(
        &mut self,
        page: usize,
        guid: u64,
        parent: Option<u32>,
        origin: [f64; 2],
        history: &History,
    ) -> Result<Layer, Refusal> {
        self.ready_components().map_err(|error| failed(&error))?;
        let shown = self.pages.get(page).ok_or_else(missing_layer)?;
        let holder = match parent {
            Some(id) => {
                let into = shown.layer(id).ok_or_else(missing_layer)?;
                self.keeps_layers(into)?;
                if !matches!(into.kind.as_str(), "Frame" | "Symbol" | "Section") {
                    return Err(Refusal::HoldsNothing(into.name.clone()));
                }
                self.fig.index.find(into.guid)
            }
            None => self.page_record(page),
        };
        let holder = holder.ok_or_else(|| failed(&"the file has no such layer"))?;
        let component = self.placeable(guid, history)?;
        let around: Vec<u64> = holders(shown, parent.and_then(|id| shown.layer(id))).collect();
        let places = places_of(&self.fig.index, records_under(&self.fig.index, component));
        if around
            .iter()
            .any(|&holder| holder == guid || places.contains(&holder))
        {
            let name = self.fig.record(component).ok();
            let name = name.and_then(|record| record.name().cloned());
            return Err(Refusal::PlacesItself(name.unwrap_or_default()));
        }
        let top = crate::save::order_between(&self.top_position(holder));
        let guid = self
            .add_instance_record(holder, &top, component, origin)
            .map_err(|error| failed(&error))?;
        self.read_back(page, guid)
    }

    /// The record of the component of this GUID, one `history` has not deleted.
    pub(crate) fn placeable(&self, guid: u64, history: &History) -> Result<RecordId, Refusal> {
        let index = &self.fig.index;
        index
            .find(guid)
            .filter(|&at| index.records[at].ty == index.ids.symbol)
            .filter(|_| !self.deleted(history).contains(&guid))
            .ok_or_else(|| failed(&"the component was deleted"))
    }

    /// Reads a page again, without taking it as the document's, and returns the layer of the
    /// record of this GUID.
    pub(crate) fn read_back(&mut self, page: usize, guid: u64) -> Result<Layer, Refusal> {
        let canvas = self
            .pages
            .get(page)
            .map(|page| page.guid)
            .ok_or_else(missing_layer)?;
        let ids = self
            .pages
            .get_mut(page)
            .and_then(Page::ids_mut)
            .ok_or_else(|| failed(&"the page is not read"))?;
        let (read, _) = read_layers(&self.fig, &mut self.images, canvas, ids, &mut self.next_id)
            .map_err(|error| failed(&error))?
            .ok_or_else(|| failed(&"the page cannot be read"))?;
        read.iter()
            .find_map(|layer| placed(layer, guid))
            .cloned()
            .ok_or_else(|| failed(&"the new layer cannot be read back"))
    }

    /// Whether instances, or what else reads the file, show a main component other than as
    /// its page has it now: a component was made or renamed, or one that is placed was edited.
    /// [`Document::propagate`] brings them up to date.
    #[must_use]
    pub fn instances_stale(&self) -> bool {
        self.components_edited(false)
    }

    /// Brings the file up to date with the main components before a new instance reads one,
    /// whether or not it is placed yet.
    pub(crate) fn ready_components(&mut self) -> Result<(), SaveError> {
        if self.components_edited(true) {
            self.commit_edits()
        } else {
            self.restore_file()
        }
    }

    /// Whether a component was made or renamed, or one that counts was edited: any where
    /// `unplaced` ones count too, else one that is placed.
    fn components_edited(&self, unplaced: bool) -> bool {
        let index = &self.fig.index;
        let placed = |guid: u64| {
            (0..index.records.len())
                .map(RecordId::from)
                .any(|at| placed_by(index, at).any(|component| component == guid))
        };
        self.pages.iter().any(|page| {
            if page.ids().is_none() || page.removed {
                return false;
            }
            let shown = main_components(&page.layers);
            shown.iter().any(|layer| {
                page.components
                    .iter()
                    .find(|read| read.id == layer.id)
                    .is_none_or(|read| {
                        read.name != layer.name
                            || !alike(layer, read) && (unplaced || placed(layer.guid))
                    })
            }) || page
                .components
                .iter()
                .any(|read| shown.iter().all(|layer| layer.id != read.id))
        })
    }

    /// Shows the edits of components in their instances, keeping every layer's id.
    ///
    /// # Errors
    /// When an edit cannot be saved, which leaves the instances as they were.
    pub fn propagate(&mut self) -> Result<(), SaveError> {
        self.commit_edits()
    }

    /// A frame that holds what the instance `id` of a page shows, ready to stand in its place.
    /// [`History::detach`] puts it there.
    ///
    /// # Errors
    /// Why it cannot be made, or what of the instance a frame would not keep.
    pub fn detach(&mut self, page: usize, id: u32) -> Result<Layer, Refusal> {
        self.restore_file().map_err(|error| failed(&error))?;
        let shown = self.pages.get(page).ok_or_else(missing_layer)?;
        let layer = shown.layer(id).ok_or_else(missing_layer)?;
        if layer.in_instance {
            return Err(Refusal::InsideInstance);
        }
        let index = &self.fig.index;
        let record = index
            .find(layer.guid)
            .ok_or_else(|| failed(&"the file has no such layer"))?;
        let component = layer
            .component
            .filter(|&guid| guid != NO_GUID)
            .and_then(|guid| index.find(guid))
            .ok_or_else(|| Refusal::ComponentGone(layer.name.clone()))?;
        let records = self
            .detached(component, record)
            .map_err(|error| failed(&error))?;
        let parent = index.records[record].parent;
        let position = self.after(record);
        let held = (self.fig.message.clone(), self.grown, self.minted);
        let guids = self
            .add_copies(&records, parent, &position)
            .map_err(|error| failed(&error))?;
        let root = guids[&records.root()];
        let made = self.write_detached(page, id, root, &guids);
        if made.is_err() {
            let (message, grown, minted) = held;
            self.restore_message(message)
                .map_err(|error| failed(&error))?;
            (self.grown, self.minted) = (grown, minted);
        }
        made
    }

    /// Gives the records copied for a frame what the instance `id` shows over them, and returns
    /// the frame as it is read then.
    fn write_detached(
        &mut self,
        page: usize,
        id: u32,
        root: u64,
        guids: &HashMap<u64, u64>,
    ) -> Result<Layer, Refusal> {
        let mut read = self.read_back(page, root)?;
        // A component property can put another component in the place of a nested one.
        let shown = self.pages.get(page).ok_or_else(missing_layer)?;
        let mut swaps = Vec::new();
        swapped(
            shown.layer(id).ok_or_else(missing_layer)?,
            &read,
            &mut swaps,
        );
        if !swaps.is_empty() {
            self.swap_records(&swaps).map_err(|error| failed(&error))?;
            read = self.read_back(page, root)?;
        }
        let shown = self.pages.get(page).ok_or_else(missing_layer)?;
        let mut frame = shown.layer(id).ok_or_else(missing_layer)?.clone();
        adopt(&mut frame, &read, guids)
            .ok_or_else(|| failed(&"the instance holds layers its component does not"))?;
        let made = frame.id;
        let layers = &mut self.pages[page].layers;
        let (siblings, at) = siblings_mut(layers, id).ok_or_else(missing_layer)?;
        siblings.insert(at + 1, frame);
        let written = self.propagate();
        let taken = siblings_mut(&mut self.pages[page].layers, made)
            .map(|(siblings, at)| siblings.remove(at));
        written.map_err(|error| failed(&format!("Cannot detach: {error}")))?;
        taken.ok_or_else(missing_layer)
    }
}

/// The outermost main components among `layers` and what they hold, outside instances.
pub(crate) fn main_components(layers: &[Layer]) -> Vec<&Layer> {
    fn walk<'a>(layers: &'a [Layer], found: &mut Vec<&'a Layer>) {
        for layer in layers.iter().filter(|layer| !layer.in_instance) {
            match layer.kind.as_str() {
                "Symbol" => found.push(layer),
                "Instance" => {}
                _ => walk(&layer.children, found),
            }
        }
    }
    let mut found = Vec::new();
    walk(layers, &mut found);
    found
}

/// Whether two readings of a layer and of what it holds would be saved the same.
fn alike(layer: &Layer, other: &Layer) -> bool {
    differences(layer, other).is_empty()
        && layer.children.len() == other.children.len()
        && layer
            .children
            .iter()
            .zip(&other.children)
            .all(|(layer, other)| layer.id == other.id && alike(layer, other))
}

/// The instances of `read` that place another component than those of `shown` in their places,
/// each with the one shown.
fn swapped(shown: &Layer, read: &Layer, found: &mut Vec<(u64, u64)>) {
    for (shown, read) in shown.children.iter().zip(&read.children) {
        match (shown.component, read.component) {
            (Some(one), Some(other)) if one != other => found.push((read.guid, one)),
            (Some(_), _) => {}
            (None, _) => swapped(shown, read, found),
        }
    }
}

/// Gives a copy of an instance the ids and GUIDs of the frame read for it, layer by layer. None
/// where the frame does not hold the same layers.
fn adopt(layer: &mut Layer, read: &Layer, guids: &HashMap<u64, u64>) -> Option<()> {
    layer.id = read.id;
    layer.guid = read.guid;
    layer.in_instance = read.in_instance;
    layer.component = read.component;
    layer.kind.clone_from(&read.kind);
    layer.props.clone_from(&read.props);
    layer.bindings.clone_from(&read.bindings);
    // What an instance scaled is its own size once out of it.
    layer.scales.clone_from(&read.scales);
    if layer.children.len() != read.children.len() {
        return None;
    }
    for (child, copy) in layer.children.iter_mut().zip(&read.children) {
        if copy.guid != *guids.get(&child.guid).unwrap_or(&child.guid) {
            return None;
        }
        adopt(child, copy, guids)?;
    }
    Some(())
}

/// The GUIDs of the main components that are `layer` or hold it.
fn holders<'p>(page: &'p Page, layer: Option<&'p Layer>) -> impl Iterator<Item = u64> + 'p {
    std::iter::successors(layer, |layer| page.parent_of(layer.id))
        .filter(|layer| layer.kind == "Symbol")
        .map(|layer| layer.guid)
}

fn missing_layer() -> Refusal {
    failed(&"there is no such layer")
}

fn failed(error: &dyn std::fmt::Display) -> Refusal {
    Refusal::Failed(error.to_string())
}
