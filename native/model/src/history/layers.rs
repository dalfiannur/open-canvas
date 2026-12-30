//! The steps that change which layers a page has.

use super::{History, Property, Step};
use crate::{
    document::{Layer, Page, siblings_mut},
    layout::{self, Measure},
    remove::{Slot, emptied},
};

impl History {
    /// Deletes a layer of a page, with the groups it leaves empty, and lays out what that
    /// changes. Which layers may be deleted is for [`Document::removable`] to say.
    ///
    /// [`Document::removable`]: crate::document::Document::removable
    pub fn remove(
        &mut self,
        pages: &mut [Page],
        page: usize,
        layer: u32,
        measure: &mut dyn Measure,
    ) -> bool {
        let Some(shown) = pages.get_mut(page) else {
            return false;
        };
        let layer = emptied(shown, layer);
        let mut slot = Slot::default();
        if !slot.swap(shown, layer) {
            return false;
        }
        let follows = slot.parent().map_or_else(Vec::new, |parent| {
            layout::reflow(&mut shown.layers, parent, None, measure)
        });
        self.undone.clear();
        self.done.push(Step {
            page,
            layer,
            value: Property::Removed(slot),
            follows,
            also: Vec::new(),
            joined: false,
        });
        // Nothing joins a removal.
        self.open = false;
        true
    }

    /// The layers out of their pages: those deleted, and the copies whose duplication was
    /// undone.
    pub(crate) fn removed(&self) -> impl Iterator<Item = &Layer> {
        self.done
            .iter()
            .chain(&self.undone)
            .flat_map(|step| {
                std::iter::once(&step.value).chain(step.follows.iter().map(|(_, value)| value))
            })
            .filter_map(|value| match value {
                Property::Removed(slot) => slot.held(),
                _ => None,
            })
    }

    /// Puts a copy of the layer `after` of a page right after it, as a step that takes it out
    /// again, and lays out what that changes. [`Document::duplicate`] makes the copy.
    ///
    /// [`Document::duplicate`]: crate::document::Document::duplicate
    pub fn insert(
        &mut self,
        pages: &mut [Page],
        page: usize,
        after: u32,
        copy: Layer,
        measure: &mut dyn Measure,
    ) -> bool {
        let Some(shown) = pages.get_mut(page) else {
            return false;
        };
        let parent = shown.parent_of(after).map(|parent| parent.id);
        let id = copy.id;
        let Some((siblings, at)) = siblings_mut(&mut shown.layers, after) else {
            return false;
        };
        siblings.insert(at + 1, copy);
        self.added(shown, page, parent, id, measure);
        true
    }

    /// Puts a new layer on top of what `parent` of a page holds, or of the page itself, as a
    /// step that takes it out again, and lays out what that changes. [`Document::create`] makes
    /// the layer.
    ///
    /// [`Document::create`]: crate::document::Document::create
    pub fn append(
        &mut self,
        pages: &mut [Page],
        page: usize,
        parent: Option<u32>,
        layer: Layer,
        measure: &mut dyn Measure,
    ) -> bool {
        let Some(shown) = pages.get_mut(page) else {
            return false;
        };
        let id = layer.id;
        let siblings = match parent {
            Some(parent) => shown.find_mut(parent).map(|parent| &mut parent.children),
            None => Some(&mut shown.layers),
        };
        let Some(siblings) = siblings else {
            return false;
        };
        siblings.push(layer);
        self.added(shown, page, parent, id, measure);
        true
    }

    /// Records the step that added the layer `id` to what `parent` holds.
    fn added(
        &mut self,
        shown: &mut Page,
        page: usize,
        parent: Option<u32>,
        id: u32,
        measure: &mut dyn Measure,
    ) {
        let follows = parent.map_or_else(Vec::new, |parent| {
            layout::reflow(&mut shown.layers, parent, None, measure)
        });
        self.undone.clear();
        self.done.push(Step {
            page,
            layer: id,
            value: Property::Removed(Slot::default()),
            follows,
            also: Vec::new(),
            joined: false,
        });
        self.open = false;
    }
}
