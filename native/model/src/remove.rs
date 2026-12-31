//! Deleting layers: which may be, and how one is held while it is out of its page. What keeps a
//! layer from being deleted or duplicated.

use std::{collections::HashSet, fmt};

use open_pencil_fig::index::{Index, RecordId};

use crate::{
    document::{Document, Layer, Page, siblings_mut},
    history::History,
};

/// Why a layer cannot be deleted or duplicated.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    /// The component says which layers an instance holds.
    InsideInstance,
    /// An instance outside what is deleted places this component, or one that goes with it.
    ComponentInUse(String),
    /// A copy would share the slot content of an instance it holds.
    SlotContent(String),
    /// Only frames, components, and sections hold layers.
    HoldsNothing(String),
    /// A layer cannot hold itself.
    IntoItself,
    /// A boolean operation's outline is saved from the layers it has.
    BooleanOperation(String),
    /// A component set's layers are its variants.
    ComponentSet(String),
    SectionInFrame,
    ComponentInComponent(String),
    /// The layer places a component that would hold it.
    PlacesItself(String),
    /// A grid has no empty cell for what would go into it.
    GridFull(String),
    /// Only a frame or a component has auto layout.
    NotFramed(String),
    /// Only a group, a frame, or a section that holds layers is ungrouped.
    NotGrouped(String),
    /// A document keeps at least one page.
    LastPage,
    /// The layer is a main component as it is.
    AlreadyComponent(String),
    /// What is pasted places a component that has been deleted.
    ComponentGone(String),
    /// The file could not be read or written.
    Failed(String),
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InsideInstance => write!(
                f,
                "The component says which layers an instance holds: one inside it can only be hidden"
            ),
            Self::ComponentInUse(name) => write!(
                f,
                "\u{201c}{name}\u{201d} has instances: delete them before the component"
            ),
            Self::SlotContent(name) => write!(
                f,
                "\u{201c}{name}\u{201d} holds slot content, which cannot be duplicated yet"
            ),
            Self::HoldsNothing(name) => {
                write!(f, "\u{201c}{name}\u{201d} holds no layers")
            }
            Self::IntoItself => write!(f, "A layer cannot be put into itself"),
            Self::BooleanOperation(name) => write!(
                f,
                "The layers of the boolean operation \u{201c}{name}\u{201d} cannot change yet"
            ),
            Self::ComponentSet(name) => write!(
                f,
                "The variants of \u{201c}{name}\u{201d} cannot change yet"
            ),
            Self::SectionInFrame => write!(f, "A section goes on the page or in a section"),
            Self::ComponentInComponent(name) => write!(
                f,
                "\u{201c}{name}\u{201d} is or holds a component, which cannot go into another"
            ),
            Self::PlacesItself(name) => write!(
                f,
                "\u{201c}{name}\u{201d} has an instance of the component it would go into"
            ),
            Self::LastPage => write!(f, "The only page cannot be deleted"),
            Self::AlreadyComponent(name) => {
                write!(f, "\u{201c}{name}\u{201d} is a component already")
            }
            Self::ComponentGone(name) => write!(
                f,
                "\u{201c}{name}\u{201d} has an instance of a component that was deleted"
            ),
            Self::NotFramed(name) => write!(
                f,
                "\u{201c}{name}\u{201d} takes no auto layout: a frame or a component does"
            ),
            Self::NotGrouped(name) => write!(
                f,
                "\u{201c}{name}\u{201d} cannot be ungrouped: a group, frame, or section with layers can"
            ),
            Self::GridFull(name) => {
                write!(f, "The grid \u{201c}{name}\u{201d} has no empty cell")
            }
            Self::Failed(error) => write!(f, "{error}"),
        }
    }
}

/// A layer's place among its siblings, and the layer while it is taken out of it.
#[derive(Debug, Clone, Default)]
pub struct Slot {
    parent: Option<u32>,
    at: usize,
    layer: Option<Box<Layer>>,
}

impl PartialEq for Slot {
    fn eq(&self, other: &Self) -> bool {
        (self.parent, self.at, self.layer.is_some())
            == (other.parent, other.at, other.layer.is_some())
    }
}

impl Slot {
    /// The layer, while it is out.
    pub(crate) fn held(&self) -> Option<&Layer> {
        self.layer.as_deref()
    }

    /// The layer it was taken from, none for the page itself.
    pub(crate) fn parent(&self) -> Option<u32> {
        self.parent
    }

    /// Puts the held layer back, or takes the layer `id` out. False where there is neither.
    pub(crate) fn swap(&mut self, page: &mut Page, id: u32) -> bool {
        if self.layer.is_none() {
            self.parent = page.parent_of(id).map(|parent| parent.id);
            let Some((siblings, at)) = siblings_mut(&mut page.layers, id) else {
                return false;
            };
            self.at = at;
            self.layer = Some(Box::new(siblings.remove(at)));
            return true;
        }
        let siblings = match self.parent {
            Some(parent) => match page.find_mut(parent) {
                Some(parent) => &mut parent.children,
                None => return false,
            },
            None => &mut page.layers,
        };
        if let Some(layer) = self.layer.take() {
            siblings.insert(self.at.min(siblings.len()), *layer);
        }
        true
    }
}

/// The layer that goes when `id` is deleted: the outermost group that it would leave empty, or
/// else itself.
pub(crate) fn emptied(page: &Page, id: u32) -> u32 {
    let mut goes = id;
    while let Some(group) = page.parent_of(goes)
        && group.fits_children
        && group.children.len() == 1
    {
        goes = group.id;
    }
    goes
}

impl Document {
    /// Whether a layer of a page can be deleted, with what `history` has already deleted gone.
    ///
    /// # Errors
    /// Why it cannot.
    pub fn removable(&self, page: usize, id: u32, history: &History) -> Result<(), Refusal> {
        let Some(shown) = self.pages.get(page) else {
            return Ok(());
        };
        let Some(layer) = shown.layer(emptied(shown, id)) else {
            return Ok(());
        };
        if layer.in_instance {
            return Err(Refusal::InsideInstance);
        }
        let index = &self.fig.index;
        let under = |layer: &Layer| records_of(index, layer);
        let leaving: HashSet<RecordId> = under(layer).into_iter().collect();
        let components: HashSet<u64> = leaving
            .iter()
            .map(|&record| &index.records[record])
            .filter(|record| record.ty == index.ids.symbol)
            .map(|record| record.guid)
            .collect();
        if components.is_empty() {
            return Ok(());
        }
        let gone: HashSet<RecordId> = history.removed().flat_map(under).collect();
        let placed = (0..index.records.len()).map(RecordId::from).any(|at| {
            !leaving.contains(&at)
                && !gone.contains(&at)
                && placed_by(index, at).any(|component| components.contains(&component))
        });
        if placed {
            Err(Refusal::ComponentInUse(layer.name.clone()))
        } else {
            Ok(())
        }
    }
}

/// The components a record places, or has an override or a property that would.
pub(crate) fn placed_by(index: &Index, at: RecordId) -> impl Iterator<Item = u64> + '_ {
    let record = &index.records[at];
    let overrides = &index.overrides[record.overrides.range()];
    let assigned = std::iter::once(record.assignments)
        .chain(overrides.iter().map(|entry| entry.assignments))
        .flat_map(|run| &index.assignments[run.range()])
        .filter_map(|assignment| assignment.value.as_ref());
    let initial = index.definitions[record.definitions.range()]
        .iter()
        .filter_map(|definition| definition.initial.as_ref());
    std::iter::once(record.component)
        .chain(overrides.iter().map(|entry| entry.swap))
        .chain(assigned.chain(initial).map(|value| value.component))
}

/// The records of a layer and of what it holds as the page has them now, which the file may
/// still keep under other parents. An instance's are the file's.
pub(crate) fn records_of(index: &Index, layer: &Layer) -> Vec<RecordId> {
    fn walk(index: &Index, layer: &Layer, found: &mut Vec<RecordId>) {
        let Some(record) = index.find(layer.guid) else {
            return;
        };
        if layer.kind == "Instance" {
            found.extend(records_under(index, record));
            return;
        }
        found.push(record);
        for child in &layer.children {
            walk(index, child, found);
        }
    }
    let mut found = Vec::new();
    walk(index, layer, &mut found);
    found
}

/// A record and everything it holds, each after what holds it.
pub(crate) fn records_under(index: &Index, record: RecordId) -> Vec<RecordId> {
    let mut found = vec![record];
    let mut at = 0;
    while let Some(&next) = found.get(at) {
        found.extend_from_slice(index.children(next));
        at += 1;
    }
    found
}

#[cfg(test)]
mod tests;
