//! Undo and redo of edits, each of which gives one property of one layer a new value, with what
//! auto layout changes to follow it.

use std::mem::{discriminant, swap};

use crate::{
    document::{Layer, Page, siblings_mut},
    layout::{self, Measure, Sizing},
    paint::{Fill, Rgba},
    remove::{Slot, emptied},
};

/// One property of a layer, with a value for it. A paint is named by its position, and is a solid
/// color.
#[derive(Debug, Clone, PartialEq)]
pub enum Property {
    Name(String),
    Visible(bool),
    Opacity(f32),
    /// Where the layer sits in its parent.
    Position([f64; 2]),
    Size([f64; 2]),
    Radii([f32; 4]),
    Fill(usize, Rgba),
    Stroke(usize, Rgba),
    StrokeWeight(f32),
    Characters(String),
    FontSize(f32),
    /// Where the layer comes among its siblings.
    Order(usize),
    /// What follows its content, and what fills its stack.
    Sizing(Sizing),
    /// The row and column of a grid the layer starts in, by their ids.
    Cell([u64; 2]),
    /// Position and size at once, as a dragged handle gives them.
    Bounds {
        position: [f64; 2],
        size: [f64; 2],
    },
    /// The layer taken out of its page, or put back.
    Removed(Slot),
}

impl Property {
    /// What the property is called.
    #[must_use]
    pub fn label(&self) -> &'static str {
        match self {
            Self::Name(_) => "name",
            Self::Visible(_) => "visibility",
            Self::Opacity(_) => "opacity",
            Self::Position(_) => "position",
            Self::Size(_) => "size",
            Self::Radii(_) => "radius",
            Self::Fill(..) => "fill",
            Self::Stroke(..) => "stroke",
            Self::StrokeWeight(_) => "stroke weight",
            Self::Characters(_) => "text",
            Self::FontSize(_) => "font size",
            Self::Order(_) => "order",
            Self::Sizing(_) => "sizing",
            Self::Cell(_) => "cell",
            Self::Bounds { .. } => "size",
            Self::Removed(_) => "removal",
        }
    }

    /// Exchanges this value with the layer's. False, changing nothing, on a layer without the
    /// property.
    fn swap(&mut self, layer: &mut Layer) -> bool {
        match self {
            Self::Name(name) => swap(name, &mut layer.name),
            Self::Visible(visible) => swap(visible, &mut layer.visible),
            Self::Opacity(opacity) => swap(opacity, &mut layer.opacity),
            Self::Position([x, y]) => {
                swap(x, &mut layer.transform.tx);
                swap(y, &mut layer.transform.ty);
            }
            Self::Size(size) => swap(size, &mut layer.size),
            Self::Bounds { position, size } => {
                swap(&mut position[0], &mut layer.transform.tx);
                swap(&mut position[1], &mut layer.transform.ty);
                swap(size, &mut layer.size);
            }
            Self::Radii(radii) => swap(radii, &mut layer.corner_radii),
            Self::Fill(index, color) => return swap_solid(&mut layer.fills, *index, color),
            Self::Stroke(index, color) => return swap_solid(&mut layer.strokes, *index, color),
            Self::StrokeWeight(weight) => swap(weight, &mut layer.stroke_weight),
            Self::Characters(characters) => {
                let Some(text) = &mut layer.text else {
                    return false;
                };
                swap(characters, &mut text.characters);
            }
            Self::FontSize(size) => {
                let Some(text) = &mut layer.text else {
                    return false;
                };
                swap(size, &mut text.size);
            }
            // A place among siblings is not the layer's own: `apply` moves it.
            Self::Order(_) | Self::Removed(_) => return false,
            Self::Sizing(sizing) => sizing.swap(layer),
            Self::Cell([row, column]) => {
                let Some(cell) = &mut layer.place.cell else {
                    return false;
                };
                swap(row, &mut cell.row);
                swap(column, &mut cell.column);
            }
        }
        true
    }

    /// Whether both are values of the same property.
    pub(crate) fn is_like(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Fill(a, _), Self::Fill(b, _)) | (Self::Stroke(a, _), Self::Stroke(b, _)) => {
                a == b
            }
            _ => discriminant(self) == discriminant(other),
        }
    }
}

fn swap_solid(paints: &mut [Fill], index: usize, color: &mut Rgba) -> bool {
    let Some(Fill::Solid(current)) = paints.get_mut(index) else {
        return false;
    };
    swap(color, current);
    true
}

/// The properties a layer has other values of than `other`, with the layer's values. Numbers
/// compare as `f32`, which is what a `.fig` file holds them as.
pub(crate) fn differences(layer: &Layer, other: &Layer) -> Vec<Property> {
    #[expect(
        clippy::cast_possible_truncation,
        reason = "compared as the file holds it"
    )]
    let narrow = |pair: [f64; 2]| pair.map(|value| (value as f32).to_bits());
    let position = |layer: &Layer| [layer.transform.tx, layer.transform.ty];
    let bits = |values: [f32; 4]| values.map(f32::to_bits);
    // A scaled instance multiplies lengths saved in its component's units, which does not give
    // back every bit.
    let same_length = |a: f32, b: f32| (a - b).abs() <= a.abs().max(b.abs()) * 1e-5;
    let mut found = Vec::new();
    if layer.name != other.name {
        found.push(Property::Name(layer.name.clone()));
    }
    if layer.visible != other.visible {
        found.push(Property::Visible(layer.visible));
    }
    if layer.opacity.to_bits() != other.opacity.to_bits() {
        found.push(Property::Opacity(layer.opacity));
    }
    if narrow(position(layer)) != narrow(position(other)) {
        found.push(Property::Position(position(layer)));
    }
    if narrow(layer.size) != narrow(other.size) {
        found.push(Property::Size(layer.size));
    }
    if !layer
        .corner_radii
        .iter()
        .zip(other.corner_radii)
        .all(|(&a, b)| same_length(a, b))
    {
        found.push(Property::Radii(layer.corner_radii));
    }
    let paints = |of: &[Fill], others: &[Fill], property: fn(usize, Rgba) -> Property| {
        of.iter()
            .zip(others)
            .enumerate()
            .filter_map(|(index, pair)| match pair {
                (Fill::Solid(Rgba(a)), Fill::Solid(Rgba(b))) if bits(*a) != bits(*b) => {
                    Some(property(index, Rgba(*a)))
                }
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    found.extend(paints(&layer.fills, &other.fills, Property::Fill));
    found.extend(paints(&layer.strokes, &other.strokes, Property::Stroke));
    if !same_length(layer.stroke_weight, other.stroke_weight) {
        found.push(Property::StrokeWeight(layer.stroke_weight));
    }
    if let (Some(text), Some(other)) = (&layer.text, &other.text) {
        if text.characters != other.characters {
            found.push(Property::Characters(text.characters.clone()));
        }
        if !same_length(text.size, other.size) {
            found.push(Property::FontSize(text.size));
        }
    }
    let sizing = Sizing::of(layer);
    if sizing != Sizing::of(other) {
        found.push(Property::Sizing(sizing));
    }
    let held = |layer: &Layer| layer.place.cell.map(|cell| [cell.row, cell.column]);
    if let Some(cell) = held(layer)
        && held(other) != Some(cell)
    {
        found.push(Property::Cell(cell));
    }
    found
}

/// Exchanges a value with that of the layer `id` on a page. False where it has none.
fn apply(page: &mut Page, id: u32, value: &mut Property) -> bool {
    if let Property::Removed(slot) = value {
        return slot.swap(page, id);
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

/// A layer's property as it was on the other side of an edit.
#[derive(Debug)]
struct Step {
    page: usize,
    layer: u32,
    value: Property,
    /// What layout changed because of it, as it was before.
    follows: Vec<(u32, Property)>,
}

/// Whether a new value of a layer's property can change how layers are laid out.
fn reflows(page: &Page, id: u32, value: &Property) -> bool {
    let parent = page.parent_of(id);
    match value {
        Property::Visible(_)
        | Property::Size(_)
        | Property::Bounds { .. }
        | Property::Characters(_)
        | Property::FontSize(_)
        | Property::Order(_)
        | Property::Sizing(_)
        | Property::Cell(_)
        | Property::Removed(_) => true,
        // Only a group takes its size from where its children are.
        Property::Position(_) => parent.is_some_and(|parent| parent.fits_children),
        Property::StrokeWeight(_) => [parent, page.layer(id)].into_iter().flatten().any(|layer| {
            layer
                .stack
                .as_ref()
                .is_some_and(|stack| stack.counts_strokes)
        }),
        Property::Name(_)
        | Property::Opacity(_)
        | Property::Radii(_)
        | Property::Fill(..)
        | Property::Stroke(..) => false,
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
}

impl History {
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
        let Some(shown) = pages.get_mut(page) else {
            return false;
        };
        let mut follows = Vec::new();
        // A drag from cell to cell, or of a handle, goes from where it began: what it passed over
        // goes back, and layout starts from the layers as they were.
        let mut returned = false;
        let starts_over = match *value {
            Property::Cell(cell) => shown
                .layer(layer)
                .and_then(|layer| layer.place.cell)
                .is_some_and(|held| [held.row, held.column] != cell),
            Property::Bounds { .. } => true,
            _ => false,
        };
        if starts_over
            && let Some(mut step) = self.done.pop_if(|last| {
                self.open && last.page == page && last.layer == layer && last.value.is_like(value)
            })
        {
            revert(shown, &mut step);
            returned = true;
            // The step before it is another: the new value does not join it.
            self.open = false;
        }
        let size = shown.layer(layer).map(|layer| layer.size);
        let mut before = value.clone();
        if !apply(shown, layer, &mut before) || before == *value {
            if returned {
                self.undone.clear();
            }
            return returned;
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
            Some(last)
                if self.open
                    && last.page == page
                    && last.layer == layer
                    && last.value.is_like(value) =>
            {
                for (id, follow) in follows {
                    if !last
                        .follows
                        .iter()
                        .any(|(of, known)| *of == id && known.is_like(&follow))
                    {
                        last.follows.push((id, follow));
                    }
                }
                // Back where the step began, there is nothing left of it to undo.
                if last.value == *value {
                    if let Some(mut step) = self.done.pop() {
                        for (id, follow) in step.follows.iter_mut().rev() {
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
                    follows,
                });
                self.open = true;
            }
        }
        true
    }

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
        });
        // Nothing joins a removal.
        self.open = false;
        true
    }

    /// The layers deleted and not yet put back.
    pub(crate) fn removed(&self) -> impl Iterator<Item = &Layer> {
        self.done.iter().filter_map(|step| match &step.value {
            Property::Removed(slot) => slot.held(),
            _ => None,
        })
    }

    /// Whether the last step changed layers besides the one edited.
    #[must_use]
    pub fn followed(&self) -> bool {
        self.done
            .last()
            .is_some_and(|step| !step.follows.is_empty())
    }

    /// Whether the step last made or taken back changed which layers there are, or their order.
    #[must_use]
    pub fn restructured(&self) -> bool {
        [self.done.last(), self.undone.last()]
            .into_iter()
            .flatten()
            .any(|step| matches!(step.value, Property::Order(_) | Property::Removed(_)))
    }

    /// Ends the last step: the next edit starts another.
    pub fn seal(&mut self) {
        self.open = false;
    }

    /// Takes back the last step, and names the page and layer it changed.
    pub fn undo(&mut self, pages: &mut [Page]) -> Option<(usize, u32)> {
        self.seal();
        travel(&mut self.done, &mut self.undone, pages, false)
    }

    /// Makes the last step taken back again, and names the page and layer it changed.
    pub fn redo(&mut self, pages: &mut [Page]) -> Option<(usize, u32)> {
        self.seal();
        travel(&mut self.undone, &mut self.done, pages, true)
    }
}

/// Takes a step's edit back, and what followed from it.
fn revert(page: &mut Page, step: &mut Step) {
    for (id, follow) in step.follows.iter_mut().rev() {
        apply(page, *id, follow);
    }
    apply(page, step.layer, &mut step.value);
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
    let page = pages.get_mut(step.page)?;
    // What followed an edit may have changed the edited value too: it is taken back before the
    // edit is, and made again after it.
    if again {
        apply(page, step.layer, &mut step.value);
        for (id, follow) in &mut step.follows {
            apply(page, *id, follow);
        }
    } else {
        revert(page, &mut step);
    }
    let at = (step.page, step.layer);
    to.push(step);
    Some(at)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::Unmeasured;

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
