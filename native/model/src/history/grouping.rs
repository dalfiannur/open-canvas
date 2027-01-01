//! Grouping layers, and ungrouping a group, a frame, or a section, each as one step.

use super::{History, Property, Step, apply, layers::destination, of_page};
use crate::{
    document::{Page, children_mut},
    flatten::Flattening,
    group::Grouping,
    layout::{self, Measure},
    remove::Slot,
};

/// What a step has moved so far, with what each layer had before.
type Changes = Vec<(u32, Property)>;

/// Moves a layer of a page into `parent` under `before`, keeping its place on the page, and
/// notes it in `changes`. The parents it left are noted in `left`.
fn carry(
    page: &mut Page,
    id: u32,
    parent: Option<u32>,
    before: Option<u32>,
    changes: &mut Changes,
    left: &mut Vec<u32>,
) {
    let from = page.parent_of(id).map(|parent| parent.id);
    let Some(to) = destination(page, id, parent, before) else {
        return;
    };
    let mut value = Property::Moved(to);
    if apply(page, id, &mut value) {
        changes.push((id, value));
        if let Some(from) = from.filter(|&from| Some(from) != parent && !left.contains(&from)) {
            left.push(from);
        }
    }
}

/// Takes a layer out of a page and notes it in `changes`. Returns the layer it was taken from.
fn take_out(page: &mut Page, id: u32, changes: &mut Changes) -> Option<u32> {
    let mut slot = Slot::default();
    if !slot.swap(page, id) {
        return None;
    }
    let parent = slot.parent();
    changes.push((id, Property::Removed(slot)));
    parent
}

/// Lays out what changed around these layers.
fn settle(page: &mut Page, around: &[u32], changes: &mut Changes, measure: &mut dyn Measure) {
    for &id in around {
        changes.extend(layout::reflow(&mut page.layers, id, None, measure));
    }
}

impl History {
    /// Puts the layers of a grouping into its new group, and lays out what that changes. Groups
    /// left empty go. [`Document::group`] makes the grouping.
    ///
    /// [`Document::group`]: crate::document::Document::group
    pub fn group(
        &mut self,
        pages: &mut [Page],
        page: usize,
        grouping: Grouping,
        measure: &mut dyn Measure,
    ) -> bool {
        let Some(shown) = pages.get_mut(page) else {
            return false;
        };
        let Grouping {
            group,
            parent,
            before,
            layers,
        } = grouping;
        let id = group.id;
        let Some(siblings) = children_mut(shown, parent) else {
            return false;
        };
        let at = before
            .and_then(|before| siblings.iter().position(|layer| layer.id == before))
            .unwrap_or(siblings.len());
        siblings.insert(at, group);
        // Every layer goes before any is laid out again, so that they keep their places
        // relative to each other.
        let mut changes = Changes::new();
        let mut left = Vec::new();
        for &layer in &layers {
            carry(shown, layer, Some(id), None, &mut changes, &mut left);
        }
        let mut around = vec![id];
        for from in left {
            if shown
                .layer(from)
                .is_some_and(|group| group.fits_children && group.children.is_empty())
            {
                around.extend(take_out(
                    shown,
                    crate::remove::emptied(shown, from),
                    &mut changes,
                ));
            } else {
                around.push(from);
            }
        }
        settle(shown, &around, &mut changes, measure);
        self.record_step(Step {
            page,
            layer: id,
            value: Property::Removed(Slot::default()),
            follows: of_page(page, changes),
            also: layers,
            joined: true,
        });
        true
    }

    /// Puts the vector of a flattening where the topmost of its layers is and takes them out,
    /// as one step. Groups left empty go. [`Document::flatten`] makes the flattening.
    ///
    /// [`Document::flatten`]: crate::document::Document::flatten
    pub fn flatten(
        &mut self,
        pages: &mut [Page],
        page: usize,
        flattening: Flattening,
        measure: &mut dyn Measure,
    ) -> bool {
        let Flattening {
            vector,
            above,
            layers,
        } = flattening;
        let mark = self.mark();
        if !self.insert(pages, page, above, vector, measure) {
            return false;
        }
        for layer in layers {
            self.remove(pages, page, layer, measure);
        }
        self.join(mark, false);
        true
    }

    /// Puts what a group, frame, or section holds in its place and takes it out, and lays out
    /// what that changes. Returns the layers it held. [`Document::ungroupable`] says which may
    /// be.
    ///
    /// [`Document::ungroupable`]: crate::document::Document::ungroupable
    pub fn ungroup(
        &mut self,
        pages: &mut [Page],
        page: usize,
        id: u32,
        measure: &mut dyn Measure,
    ) -> Vec<u32> {
        let Some(shown) = pages.get_mut(page) else {
            return Vec::new();
        };
        let Some(group) = shown.layer(id) else {
            return Vec::new();
        };
        let held: Vec<u32> = group.children.iter().map(|layer| layer.id).collect();
        let parent = shown.parent_of(id).map(|parent| parent.id);
        let mut changes = Changes::new();
        let mut left = Vec::new();
        for &layer in &held {
            // Under the group, which keeps their order.
            carry(shown, layer, parent, Some(id), &mut changes, &mut left);
        }
        take_out(shown, id, &mut changes);
        if let Some(parent) = parent {
            settle(shown, &[parent], &mut changes, measure);
        }
        let mut changes = changes.into_iter();
        let Some((layer, value)) = changes.next() else {
            return Vec::new();
        };
        let mut also = held.clone();
        also.push(id);
        self.record_step(Step {
            page,
            layer,
            value,
            follows: of_page(page, changes),
            also,
            joined: true,
        });
        held
    }

    /// Takes in a step made of several changes, which nothing joins.
    fn record_step(&mut self, step: Step) {
        self.undone.clear();
        self.done.push(step);
        self.open = false;
    }
}
