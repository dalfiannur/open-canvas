//! Undo and redo of edits, each of which gives one property of one layer a new value, with what
//! auto layout changes to follow it.

mod differences;
mod effects;
mod grouping;
mod layers;
mod paints;
mod together;

pub(crate) use differences::differences;
pub use effects::EffectSource;
pub use paints::{PaintList, PaintSlot, Source};

use std::mem::{discriminant, swap};

use crate::{
    document::{Layer, Page, siblings_mut},
    layout::{self, Measure, Sizing, Stack},
    paint::{Effect, Fill, Rgba},
    regular::Regular,
    relocate::Move,
    remove::Slot,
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
    /// A solid paint added or removed.
    Paint(PaintSlot),
    /// The paints of a list, each by the one of the file it is written over, where they are not
    /// the file's one for one: what a save writes of added and removed paints.
    Repaint(PaintList, Vec<Source>),
    StrokeWeight(f32),
    /// The shadows and blurs, whole.
    Effects(Vec<Effect>),
    /// A frame's auto layout, or none.
    Stack(Option<Box<Stack>>),
    /// Whether auto layout leaves the layer where its constraints keep it.
    Absolute(bool),
    /// The sides of a polygon, or the points of a star and how deep they are cut.
    Regular(Regular),
    /// The least and most sizes auto layout gives the layer, across then down.
    Limits {
        min: [Option<f64>; 2],
        max: [Option<f64>; 2],
    },
    /// The effects, each by the one of the file it is written over: what a save writes of them.
    Recast(Vec<(Effect, EffectSource)>),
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
    /// The layer in another parent, or at another turn among its siblings, at the same place on
    /// the page.
    Moved(Move),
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
            Self::Fill(..)
            | Self::Paint(PaintSlot {
                list: PaintList::Fills,
                ..
            })
            | Self::Repaint(PaintList::Fills, _) => "fill",
            Self::Stroke(..)
            | Self::Paint(PaintSlot {
                list: PaintList::Strokes,
                ..
            })
            | Self::Repaint(PaintList::Strokes, _) => "stroke",
            Self::StrokeWeight(_) => "stroke weight",
            Self::Effects(_) | Self::Recast(_) => "effect",
            Self::Stack(_) => "auto layout",
            Self::Absolute(_) => "positioning",
            Self::Regular(_) => "shape",
            Self::Limits { .. } => "size limits",
            Self::Characters(_) => "text",
            Self::FontSize(_) => "font size",
            Self::Order(_) => "order",
            Self::Sizing(_) => "sizing",
            Self::Cell(_) => "cell",
            Self::Bounds { .. } => "size",
            Self::Removed(_) => "removal",
            Self::Moved(_) => "move",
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
            Self::Paint(slot) => return slot.swap(layer),
            Self::StrokeWeight(weight) => swap(weight, &mut layer.stroke_weight),
            Self::Effects(effects) => swap(effects, &mut layer.effects),
            Self::Stack(stack) => swap(stack, &mut layer.stack),
            Self::Absolute(absolute) => swap(absolute, &mut layer.place.absolute),
            Self::Regular(shape) => {
                let Some(held) = layer.regular else {
                    return false;
                };
                layer.redraw(*shape);
                *shape = held;
            }
            Self::Limits { min, max } => {
                swap(min, &mut layer.place.min);
                swap(max, &mut layer.place.max);
            }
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
            Self::Order(_)
            | Self::Removed(_)
            | Self::Moved(_)
            | Self::Repaint(..)
            | Self::Recast(_) => return false,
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
            (Self::Paint(a), Self::Paint(b)) => a.list == b.list,
            (Self::Repaint(a, _), Self::Repaint(b, _)) => a == b,
            // A color of a list written whole is checked with the list.
            (Self::Recast(_), Self::Effects(_))
            | (Self::Repaint(PaintList::Fills, _), Self::Fill(..))
            | (Self::Repaint(PaintList::Strokes, _), Self::Stroke(..)) => true,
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

/// Exchanges a value with that of the layer `id` on a page. False where it has none.
fn apply(page: &mut Page, id: u32, value: &mut Property) -> bool {
    match value {
        Property::Removed(slot) => return slot.swap(page, id),
        Property::Moved(to) => return to.swap(page, id),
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

/// A layer's property as it was on the other side of an edit.
#[derive(Debug)]
struct Step {
    page: usize,
    layer: u32,
    value: Property,
    /// What layout changed because of it, as it was before; in a step of several edits, the
    /// later ones too.
    follows: Vec<(u32, Property)>,
    /// The other layers a step of several edits was asked to change.
    also: Vec<u32>,
    /// Whether the step is one of [`History::join`].
    joined: bool,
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
        | Property::Removed(_)
        | Property::Moved(_)
        | Property::Stack(_)
        | Property::Absolute(_)
        | Property::Limits { .. } => true,
        Property::Regular(_) => false,
        // Only a group takes its size from where its children are.
        Property::Position(_) => parent.is_some_and(|parent| parent.fits_children),
        Property::StrokeWeight(_)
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
        | Property::Recast(_) => false,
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
            // A paint added or removed is a step of its own.
            Some(last)
                if self.open
                    && !matches!(value, Property::Paint(_))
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
                .any(|(_, follow)| matches!(follow, Property::Size(_) | Property::Bounds { .. }))
        })
    }

    /// Whether the step last made or taken back changed which layers there are, or their order.
    #[must_use]
    pub fn restructured(&self) -> bool {
        [self.done.last(), self.undone.last()]
            .into_iter()
            .flatten()
            .flat_map(|step| {
                std::iter::once(&step.value).chain(step.follows.iter().map(|(_, value)| value))
            })
            .any(|value| {
                matches!(
                    value,
                    Property::Order(_) | Property::Removed(_) | Property::Moved(_)
                )
            })
    }

    /// Ends the last step: the next edit starts another.
    pub fn seal(&mut self) {
        self.open = false;
    }

    /// Takes back the last step, and names the page and layer it changed.
    pub fn undo(&mut self, pages: &mut [Page]) -> Option<(usize, u32)> {
        self.seal();
        let at = travel(&mut self.done, &mut self.undone, pages, false)?;
        Self::travel_over(&mut self.travelled, self.undone.last());
        Some(at)
    }

    /// Makes the last step taken back again, and names the page and layer it changed.
    pub fn redo(&mut self, pages: &mut [Page]) -> Option<(usize, u32)> {
        self.seal();
        let at = travel(&mut self.undone, &mut self.done, pages, true)?;
        Self::travel_over(&mut self.travelled, self.done.last());
        Some(at)
    }

    fn travel_over(travelled: &mut Vec<u32>, step: Option<&Step>) {
        travelled.clear();
        if let Some(step) = step {
            travelled.push(step.layer);
            travelled.extend(&step.also);
        }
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
