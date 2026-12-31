//! The steps that change which layers a page has.

use super::{History, Property, Role, Step, of_page, styles::follow_all};
use crate::{
    document::{Affine, Layer, Page, children_mut, siblings_mut},
    duplicate::free_cell,
    layout::{self, Cell, Direction, Measure},
    relocate::Move,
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
            follows: of_page(page, follows),
            also: Vec::new(),
            joined: false,
        });
        // Nothing joins a removal.
        self.open = false;
        true
    }

    /// Makes a frame or a group of a page a main component. [`Document::componentable`] says
    /// which may be.
    ///
    /// [`Document::componentable`]: crate::document::Document::componentable
    pub fn make_component(&mut self, pages: &mut [Page], page: usize, id: u32) -> bool {
        let Some(shown) = pages.get_mut(page) else {
            return false;
        };
        let mut value = Property::Component(Role {
            component: true,
            group: false,
        });
        if !super::apply(shown, id, &mut value) {
            return false;
        }
        self.undone.clear();
        self.done.push(Step {
            page,
            layer: id,
            value,
            follows: Vec::new(),
            also: Vec::new(),
            joined: false,
        });
        self.open = false;
        true
    }

    /// Puts `frame` in the place of the instance `id` of a page, as one step.
    /// [`Document::detach`] makes the frame.
    ///
    /// [`Document::detach`]: crate::document::Document::detach
    pub fn detach(
        &mut self,
        pages: &mut [Page],
        page: usize,
        id: u32,
        frame: Layer,
        measure: &mut dyn Measure,
    ) -> bool {
        self.seal();
        let mark = self.done.len();
        if !self.insert(pages, page, id, frame, measure) {
            return false;
        }
        self.remove(pages, page, id, measure);
        self.join(mark, false);
        true
    }

    /// The layers out of their pages: those deleted, and the copies whose duplication was
    /// undone.
    pub(crate) fn removed(&self) -> impl Iterator<Item = &Layer> {
        self.done
            .iter()
            .chain(&self.undone)
            .flat_map(|step| {
                std::iter::once(&step.value).chain(step.follows.iter().map(|(.., value)| value))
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
        // A copy may have been taken before an edit of a style it follows.
        follow_all(pages);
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
        let Some(siblings) = children_mut(shown, parent) else {
            return false;
        };
        siblings.push(layer);
        self.added(shown, page, parent, id, measure);
        // A copy may have been taken before an edit of a style it follows.
        follow_all(pages);
        true
    }

    /// Puts a layer of a page into `parent`, or the page itself, under `before` among what it
    /// holds, or on top, keeping its place on the page, and lays out what that changes. A group
    /// left empty goes. False where nothing changes. Which layers may move is for
    /// [`Document::movable`] to say.
    ///
    /// [`Document::movable`]: crate::document::Document::movable
    pub fn relocate(
        &mut self,
        pages: &mut [Page],
        page: usize,
        id: u32,
        parent: Option<u32>,
        before: Option<u32>,
        measure: &mut dyn Measure,
    ) -> bool {
        let Some(shown) = pages.get_mut(page) else {
            return false;
        };
        let Some(to) = destination(shown, id, parent, before) else {
            return false;
        };
        let from = shown.parent_of(id).map(|parent| parent.id);
        let mut value = Property::Moved(to);
        if !super::apply(shown, id, &mut value) {
            return false;
        }
        // What it left closes up, and what it entered makes room.
        let mut follows = from
            .filter(|_| from != parent)
            .map_or_else(Vec::new, |from| {
                layout::reflow(&mut shown.layers, from, None, measure)
            });
        if let Some(parent) = parent {
            follows.extend(layout::reflow(&mut shown.layers, parent, None, measure));
        }
        let emptied = from.filter(|&from| {
            shown
                .layer(from)
                .is_some_and(|group| group.fits_children && group.children.is_empty())
        });
        self.undone.clear();
        let mark = self.done.len();
        self.done.push(Step {
            page,
            layer: id,
            value,
            follows: of_page(page, follows),
            also: Vec::new(),
            joined: false,
        });
        self.open = false;
        if let Some(group) = emptied {
            self.remove(pages, page, group, measure);
            self.join(mark, false);
        }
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
            follows: of_page(page, follows),
            also: Vec::new(),
            joined: false,
        });
        self.open = false;
    }
}

/// Where the layer `id` stands once put into `parent` under `before`; none where it is there
/// already or cannot be.
pub(super) fn destination(
    page: &Page,
    id: u32,
    parent: Option<u32>,
    before: Option<u32>,
) -> Option<Move> {
    let (layer, world) = page.with_world(id)?;
    let from = page.parent_of(id);
    let (into, turned) = match parent {
        Some(parent) => {
            let (into, turned) = page.with_world(parent)?;
            (Some(into), turned)
        }
        None => (None, Affine::IDENTITY),
    };
    let siblings = into.map_or(&page.layers, |into| &into.children);
    let others = || siblings.iter().filter(|sibling| sibling.id != id);
    let at = before
        .and_then(|before| others().position(|sibling| sibling.id == before))
        .unwrap_or_else(|| others().count());
    if from.map(|from| from.id) == parent {
        let now = siblings.iter().position(|sibling| sibling.id == id)?;
        return (at != now).then_some(Move {
            parent,
            at,
            transform: layer.transform,
            cell: layer.place.cell,
        });
    }
    let transform = turned.inverse()?.then_after(&world);
    let cell = into
        .and_then(|into| into.stack.as_deref().zip(Some(into)))
        .filter(|(stack, _)| stack.direction == Direction::Grid)
        .and_then(|(stack, into)| free_cell(into, stack, &[]))
        .map(|[row, column]| Cell {
            row,
            column,
            span: [1, 1],
        });
    Some(Move {
        parent,
        at,
        transform,
        cell: cell.or(layer.place.cell),
    })
}
