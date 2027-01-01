//! Undo and redo of edits, each of which gives one property of one layer a new value, with what
//! auto layout changes to follow it.

mod differences;
mod effects;
mod grouping;
mod layers;
mod paints;
mod property;
mod styles;
mod together;

pub(crate) use differences::differences;
pub use effects::{EffectSource, Source as EntrySource, effect_entries};
pub(crate) use effects::{same_effect, set_effect_entries, sources};
pub use paints::{Entry, PaintList, PaintSlot, Source};
pub use property::{Property, Role};

use crate::{
    document::{Page, siblings_mut},
    layout::{self, Measure},
};

/// Exchanges a value with that of the layer `id` on a page. False where it has none.
fn apply(page: &mut Page, id: u32, value: &mut Property) -> bool {
    match value {
        Property::Removed(slot) => return slot.swap(page, id),
        Property::PageName(name) => {
            std::mem::swap(name, &mut page.name);
            return true;
        }
        Property::PageColor(color) => {
            std::mem::swap(color, &mut page.background);
            return true;
        }
        Property::PageRemoved(removed) => {
            std::mem::swap(removed, &mut page.removed);
            return true;
        }
        Property::PagePosition(position) => {
            std::mem::swap(position, &mut page.position);
            return true;
        }
        Property::Moved(to) => return to.swap(page, id),
        Property::Style(style) => {
            let held = page.styles.iter_mut().find(|held| held.guid == style.guid);
            return held.is_some_and(|held| {
                std::mem::swap(&mut **style, held);
                true
            });
        }
        _ => {}
    }
    let Property::Order(order) = value else {
        return page.find_mut(id).is_some_and(|layer| value.swap(layer));
    };
    let Some((siblings, at)) = siblings_mut(&mut page.layers, id) else {
        return false;
    };
    let to = (*order).min(siblings.len() - 1);
    let layer = siblings.remove(at);
    siblings.insert(to, layer);
    *order = at;
    true
}

/// The layer of a step that changes a page rather than a layer of it.
const NO_LAYER: u32 = u32::MAX;

/// A layer's property as it was on the other side of an edit.
#[derive(Debug)]
struct Step {
    page: usize,
    layer: u32,
    value: Property,
    /// What layout changed because of it, as it was before, by page and layer; in a step of
    /// several edits, the later ones too.
    follows: Vec<(usize, u32, Property)>,
    /// The other layers a step of several edits was asked to change.
    also: Vec<u32>,
    /// Whether the step is one of [`History::join`].
    joined: bool,
}

/// Whether a new value of a layer's property can change how layers are laid out.
fn reflows(page: &Page, id: u32, value: &Property) -> bool {
    // An operand's shape, place, or paints change what a boolean operation around it covers.
    if !matches!(value, Property::Name(_) | Property::Opacity(_))
        && crate::boolean::holds(&page.layers, id)
    {
        return true;
    }
    let parent = page.parent_of(id);
    match value {
        Property::Visible(_)
        | Property::Size(_)
        | Property::Bounds { .. }
        | Property::Transform(_)
        | Property::Characters(_)
        | Property::FontSize(_)
        | Property::Look(_)
        | Property::Order(_)
        | Property::Sizing(_)
        | Property::Cell(_)
        | Property::Removed(_)
        | Property::Moved(_)
        | Property::Stack(_)
        | Property::Absolute(_)
        | Property::Typeset(_)
        | Property::Limits { .. }
        | Property::Operation(_) => true,
        Property::Regular(_) => false,
        // Only a group takes its size from where its children are.
        Property::Position(_) => parent.is_some_and(|parent| parent.fits_children),
        Property::StrokeWeight(_)
        | Property::StrokeSide(_)
        | Property::Shown(PaintList::Strokes, ..)
        | Property::Paint(PaintSlot {
            list: PaintList::Strokes,
            ..
        }) => [parent, page.layer(id)].into_iter().flatten().any(|layer| {
            layer
                .stack
                .as_ref()
                .is_some_and(|stack| stack.counts_strokes)
        }),
        Property::Name(_)
        | Property::Opacity(_)
        | Property::Radii(_)
        | Property::Fill(..)
        | Property::Stroke(..)
        | Property::Paint(_)
        | Property::Repaint(..)
        | Property::Effects(_)
        | Property::Recast(_)
        | Property::Grids(_)
        | Property::Regrid(_)
        | Property::Component(_)
        | Property::Shown(PaintList::Fills, ..)
        | Property::Clips(_)
        | Property::Mask(_)
        | Property::Constraints(_)
        | Property::PageName(_)
        | Property::PageColor(_)
        | Property::PageRemoved(_)
        | Property::PagePosition(_)
        | Property::Relook(_)
        | Property::Linked(..)
        | Property::Paints(..)
        | Property::Style(_)
        // Read again from the file, which lays out what it places.
        | Property::Swap(_)
        | Property::Componentry(_)
        | Property::Bindings(_) => false,
    }
}

/// The edits made to a document's pages. Edits of one property of one layer make one step until
/// [`History::seal`], so that a drag or a typed value is undone at once.
#[derive(Debug, Default)]
pub struct History {
    done: Vec<Step>,
    undone: Vec<Step>,
    /// Whether the next edit may join the last step.
    open: bool,
    /// The layers of the step last taken back or made again.
    travelled: Vec<u32>,
}

impl History {
    /// Gives a page another name or color, or deletes it, as [`History::set`] gives a layer a
    /// property. False if the value changes nothing.
    pub fn set_page(&mut self, pages: &mut [Page], page: usize, value: &Property) -> bool {
        let Some(shown) = pages.get_mut(page) else {
            return false;
        };
        let mut before = value.clone();
        if !apply(shown, NO_LAYER, &mut before) || before == *value {
            return false;
        }
        self.undone.clear();
        match self.done.last() {
            // The step holds the value from before its first edit.
            Some(last)
                if self.open
                    && last.page == page
                    && last.layer == NO_LAYER
                    && last.value.is_like(value) => {}
            _ => self.done.push(Step {
                page,
                layer: NO_LAYER,
                value: before,
                follows: Vec::new(),
                also: Vec::new(),
                joined: false,
            }),
        }
        self.open = !matches!(value, Property::PageRemoved(_) | Property::PagePosition(_));
        true
    }

    /// Gives pages the positions [`Document::page_moves`] says, as one step. False where there
    /// are none.
    ///
    /// [`Document::page_moves`]: crate::document::Document::page_moves
    pub fn order_pages(&mut self, pages: &mut [Page], moves: Vec<(usize, Vec<u8>)>) -> bool {
        let mut changes = moves.into_iter().filter_map(|(at, position)| {
            let mut value = Property::PagePosition(position);
            apply(pages.get_mut(at)?, NO_LAYER, &mut value).then_some((at, value))
        });
        let Some((page, value)) = changes.next() else {
            return false;
        };
        let follows = changes.map(|(at, value)| (at, NO_LAYER, value)).collect();
        self.undone.clear();
        self.done.push(Step {
            page,
            layer: NO_LAYER,
            value,
            follows,
            also: Vec::new(),
            joined: false,
        });
        self.open = false;
        true
    }

    /// Takes in a page [`Document::add_page`] added, as a step that deletes it.
    ///
    /// [`Document::add_page`]: crate::document::Document::add_page
    pub fn add_page(&mut self, page: usize) {
        self.record_added(page, Property::PageRemoved(true));
    }

    /// Takes in what was added to a page's own values, as a step that gives it `value`.
    fn record_added(&mut self, page: usize, value: Property) {
        self.undone.clear();
        self.done.push(Step {
            page,
            layer: NO_LAYER,
            value,
            follows: Vec::new(),
            also: Vec::new(),
            joined: false,
        });
        self.open = false;
    }

    /// Gives a layer a property's value, and lays out what that changes, with `measure` sizing
    /// the texts. False if the value changes nothing.
    pub fn set(
        &mut self,
        pages: &mut [Page],
        page: usize,
        layer: u32,
        value: &Property,
        measure: &mut dyn Measure,
    ) -> bool {
        // A drag from cell to cell, or of a handle, goes from where it began: what it passed over
        // goes back, and layout starts from the layers as they were. So does a size typed digit
        // by digit, or what follows the constraints of a frame's sides would keep what each
        // digit on the way did.
        let mut returned = false;
        let starts_over = match *value {
            Property::Cell(cell) => pages
                .get(page)
                .and_then(|shown| shown.layer(layer))
                .and_then(|layer| layer.place.cell)
                .is_some_and(|held| [held.row, held.column] != cell),
            Property::Size(_) | Property::Bounds { .. } => true,
            _ => false,
        };
        if starts_over
            && let Some(mut step) = self.done.pop_if(|last| {
                self.open && last.page == page && last.layer == layer && last.value.is_like(value)
            })
        {
            revert(pages, &mut step);
            returned = true;
            // The step before it is another: the new value does not join it.
            self.open = false;
        }
        let Some(shown) = pages.get_mut(page) else {
            return false;
        };
        let mut follows = Vec::new();
        let size = shown.layer(layer).map(|layer| layer.size);
        let loosened = shown
            .layer(layer)
            .and_then(|layer| styles::loosened(layer, value));
        let mut before = value.clone();
        if !apply(shown, layer, &mut before) || before == *value {
            if returned {
                self.undone.clear();
            }
            return returned;
        }
        // A value the layer's style does not give takes the layer off it.
        if let Some(slot) = loosened {
            let mut held = Property::Linked(slot, None);
            if apply(shown, layer, &mut held) {
                follows.push((layer, held));
            }
        }
        // A cell another child holds is traded for the one left.
        if let (Property::Cell(cell), Property::Cell(left)) = (value, &before)
            && let Some(other) = occupant(shown, layer, *cell)
        {
            let mut held = Property::Cell(*left);
            if apply(shown, other, &mut held) {
                follows.push((other, held));
            }
        }
        // A side given a size by hand no longer follows its content or fills its stack.
        if let Property::Size(_) | Property::Bounds { .. } = value
            && let Some(old) = size
            && let Some(sizing) = layout::released(shown, layer, old)
        {
            let mut held = Property::Sizing(sizing);
            if apply(shown, layer, &mut held) {
                follows.push((layer, held));
            }
        }
        if reflows(shown, layer, value) {
            follows.extend(layout::reflow(&mut shown.layers, layer, size, measure));
        }
        self.undone.clear();
        match self.done.last_mut() {
            // A paint added or removed is a step of its own.
            Some(last)
                if self.open
                    && !matches!(value, Property::Paint(_) | Property::Shown(..))
                    && last.page == page
                    && last.layer == layer
                    && last.value.is_like(value) =>
            {
                for (id, follow) in follows {
                    if !last
                        .follows
                        .iter()
                        .any(|(at, of, known)| (*at, *of) == (page, id) && known.is_like(&follow))
                    {
                        last.follows.push((page, id, follow));
                    }
                }
                // Back where the step began, there is nothing left of it to undo.
                if last.value == *value {
                    if let Some(mut step) = self.done.pop() {
                        for (_, id, follow) in step.follows.iter_mut().rev() {
                            apply(shown, *id, follow);
                        }
                    }
                    self.open = false;
                }
            }
            _ => {
                self.done.push(Step {
                    page,
                    layer,
                    value: before,
                    follows: follows
                        .into_iter()
                        .map(|(id, follow)| (page, id, follow))
                        .collect(),
                    also: Vec::new(),
                    joined: false,
                });
                self.open = true;
            }
        }
        true
    }

    /// Whether the last step changed layers besides the one edited.
    #[must_use]
    pub fn followed(&self) -> bool {
        self.done.last().is_some_and(|step| {
            step.follows
                .iter()
                .any(|(.., follow)| matches!(follow, Property::Size(_) | Property::Bounds { .. }))
        })
    }

    /// Whether the step last made or taken back changed which layers there are, their order, or
    /// which of them mask which.
    #[must_use]
    pub fn restructured(&self) -> bool {
        [self.done.last(), self.undone.last()]
            .into_iter()
            .flatten()
            .flat_map(|step| {
                std::iter::once(&step.value).chain(step.follows.iter().map(|(.., value)| value))
            })
            .any(|value| {
                matches!(
                    value,
                    Property::Order(_)
                        | Property::Removed(_)
                        | Property::Moved(_)
                        | Property::Mask(_)
                )
            })
    }

    /// Whether the step last made or taken back changed what an instance places or says of
    /// component properties, which the file's reading shows.
    #[must_use]
    pub fn reshaped(&self) -> bool {
        [self.done.last(), self.undone.last()]
            .into_iter()
            .flatten()
            .flat_map(|step| {
                std::iter::once(&step.value).chain(step.follows.iter().map(|(.., value)| value))
            })
            .any(|value| {
                matches!(
                    value,
                    Property::Swap(_) | Property::Componentry(_) | Property::Bindings(_)
                )
            })
    }

    /// Whether the next edit may still join the last step, as while a value is typed.
    #[must_use]
    pub fn is_open(&self) -> bool {
        self.open
    }

    /// Ends the last step: the next edit starts another.
    pub fn seal(&mut self) {
        self.open = false;
    }

    /// Takes back the last step, and names the page and layer it changed.
    pub fn undo(&mut self, pages: &mut [Page]) -> Option<(usize, u32)> {
        self.seal();
        let at = travel(&mut self.done, &mut self.undone, pages, false)?;
        styles::follow_all(pages);
        recombine(pages, self.undone.last());
        Self::travel_over(&mut self.travelled, self.undone.last());
        Some(at)
    }

    /// Makes the last step taken back again, and names the page and layer it changed.
    pub fn redo(&mut self, pages: &mut [Page]) -> Option<(usize, u32)> {
        self.seal();
        let at = travel(&mut self.undone, &mut self.done, pages, true)?;
        styles::follow_all(pages);
        recombine(pages, self.done.last());
        Self::travel_over(&mut self.travelled, self.done.last());
        Some(at)
    }

    fn travel_over(travelled: &mut Vec<u32>, step: Option<&Step>) {
        travelled.clear();
        if let Some(step) = step {
            travelled.extend(Some(step.layer).filter(|&layer| layer != NO_LAYER));
            travelled.extend(&step.also);
        }
    }
}

/// Computes again the boolean operations of the pages a step travelled changed, whose outlines
/// no step holds.
fn recombine(pages: &mut [Page], step: Option<&Step>) {
    let Some(step) = step else {
        return;
    };
    let mut changed: Vec<usize> = step.follows.iter().map(|(page, ..)| *page).collect();
    changed.push(step.page);
    changed.sort_unstable();
    changed.dedup();
    for page in changed {
        if let Some(page) = pages.get_mut(page) {
            crate::boolean::refresh_all(&mut page.layers);
        }
    }
}

/// Takes a step's edit back, and what followed from it.
fn revert(pages: &mut [Page], step: &mut Step) {
    for (page, id, follow) in step.follows.iter_mut().rev() {
        apply_at(pages, *page, *id, follow);
    }
    apply_at(pages, step.page, step.layer, &mut step.value);
}

/// What a step's edits of one page changed besides.
fn of_page(
    page: usize,
    changes: impl IntoIterator<Item = (u32, Property)>,
) -> Vec<(usize, u32, Property)> {
    changes
        .into_iter()
        .map(|(id, value)| (page, id, value))
        .collect()
}

fn apply_at(pages: &mut [Page], page: usize, id: u32, value: &mut Property) {
    if let Some(page) = pages.get_mut(page) {
        apply(page, id, value);
    }
}

/// The sibling of the layer `id` that starts in the cell of these row and column.
fn occupant(page: &Page, id: u32, [row, column]: [u64; 2]) -> Option<u32> {
    page.parent_of(id)?
        .children
        .iter()
        .find(|child| {
            child.id != id
                && child.visible
                && !child.place.absolute
                && child
                    .place
                    .cell
                    .is_some_and(|cell| cell.row == row && cell.column == column)
        })
        .map(|child| child.id)
}

fn travel(
    from: &mut Vec<Step>,
    to: &mut Vec<Step>,
    pages: &mut [Page],
    again: bool,
) -> Option<(usize, u32)> {
    let mut step = from.pop()?;
    // What followed an edit may have changed the edited value too: it is taken back before the
    // edit is, and made again after it.
    if again {
        apply_at(pages, step.page, step.layer, &mut step.value);
        for (page, id, follow) in &mut step.follows {
            apply_at(pages, *page, *id, follow);
        }
    } else {
        revert(pages, &mut step);
    }
    let at = (step.page, step.layer);
    to.push(step);
    Some(at)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::Unmeasured;
    use crate::{document::Layer, paint::Rgba};

    fn pages() -> [Page; 1] {
        [Page::for_test(vec![Layer::for_test(1)])]
    }

    fn position(pages: &[Page]) -> [f64; 2] {
        let transform = pages[0].layers[0].transform;
        [transform.tx, transform.ty]
    }

    fn move_to(history: &mut History, pages: &mut [Page], x: f64) -> bool {
        history.set(pages, 0, 1, &Property::Position([x, 0.0]), &mut Unmeasured)
    }

    #[test]
    fn edits_of_one_property_are_one_step_until_sealed() {
        let (mut history, mut pages) = (History::default(), pages());
        move_to(&mut history, &mut pages, 1.0);
        move_to(&mut history, &mut pages, 2.0);
        history.seal();
        move_to(&mut history, &mut pages, 3.0);

        assert_eq!(history.undo(&mut pages), Some((0, 1)));
        assert_eq!(position(&pages), [2.0, 0.0]);
        history.undo(&mut pages);
        assert_eq!(position(&pages), [0.0, 0.0]);
        assert_eq!(history.undo(&mut pages), None);

        history.redo(&mut pages);
        history.redo(&mut pages);
        assert_eq!(position(&pages), [3.0, 0.0]);
        assert_eq!(history.redo(&mut pages), None);
    }

    #[test]
    fn another_property_is_another_step() {
        let (mut history, mut pages) = (History::default(), pages());
        move_to(&mut history, &mut pages, 1.0);
        history.set(&mut pages, 0, 1, &Property::Opacity(0.5), &mut Unmeasured);
        history.undo(&mut pages);
        assert!((pages[0].layers[0].opacity - 1.0).abs() < f32::EPSILON);
        assert_eq!(position(&pages), [1.0, 0.0]);
    }

    #[test]
    fn a_step_that_returns_to_its_start_is_dropped() {
        let (mut history, mut pages) = (History::default(), pages());
        move_to(&mut history, &mut pages, 1.0);
        history.seal();
        move_to(&mut history, &mut pages, 5.0);
        move_to(&mut history, &mut pages, 1.0);
        history.undo(&mut pages);
        assert_eq!(position(&pages), [0.0, 0.0]);
    }

    #[test]
    fn an_edit_that_changes_nothing_keeps_what_can_be_redone() {
        let (mut history, mut pages) = (History::default(), pages());
        move_to(&mut history, &mut pages, 1.0);
        history.undo(&mut pages);
        assert!(!move_to(&mut history, &mut pages, 0.0));
        history.redo(&mut pages);
        assert_eq!(position(&pages), [1.0, 0.0]);
    }

    #[test]
    fn a_new_edit_forgets_what_was_undone() {
        let (mut history, mut pages) = (History::default(), pages());
        move_to(&mut history, &mut pages, 1.0);
        history.undo(&mut pages);
        move_to(&mut history, &mut pages, 2.0);
        assert_eq!(history.redo(&mut pages), None);
        assert_eq!(position(&pages), [2.0, 0.0]);
    }

    #[test]
    fn a_property_the_layer_lacks_is_not_recorded() {
        let (mut history, mut pages) = (History::default(), pages());
        assert!(!history.set(&mut pages, 0, 1, &Property::FontSize(12.0), &mut Unmeasured));
        assert!(!history.set(
            &mut pages,
            0,
            1,
            &Property::Fill(0, Rgba([0.0; 4])),
            &mut Unmeasured
        ));
        assert_eq!(history.undo(&mut pages), None);
    }
}
