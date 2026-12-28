//! Undo and redo of edits, each of which gives one property of one layer a new value.

use std::mem::{discriminant, swap};

use crate::{
    document::{Layer, Page},
    paint::{Fill, Rgba},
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
    found
}

/// A layer's property as it was on the other side of an edit.
#[derive(Debug)]
struct Step {
    page: usize,
    layer: u32,
    value: Property,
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
    /// Gives a layer a property's value. False if that changes nothing.
    pub fn set(&mut self, pages: &mut [Page], page: usize, layer: u32, value: &Property) -> bool {
        let Some(target) = pages.get_mut(page).and_then(|page| page.find_mut(layer)) else {
            return false;
        };
        let mut before = value.clone();
        if !before.swap(target) || before == *value {
            return false;
        }
        self.undone.clear();
        match self.done.last() {
            Some(last)
                if self.open
                    && last.page == page
                    && last.layer == layer
                    && last.value.is_like(value) =>
            {
                // Back where the step began, there is nothing left of it to undo.
                if last.value == *value {
                    self.done.pop();
                    self.open = false;
                }
            }
            _ => {
                self.done.push(Step {
                    page,
                    layer,
                    value: before,
                });
                self.open = true;
            }
        }
        true
    }

    /// Ends the last step: the next edit starts another.
    pub fn seal(&mut self) {
        self.open = false;
    }

    /// Takes back the last step, and names the page and layer it changed.
    pub fn undo(&mut self, pages: &mut [Page]) -> Option<(usize, u32)> {
        self.seal();
        travel(&mut self.done, &mut self.undone, pages)
    }

    /// Makes the last step taken back again, and names the page and layer it changed.
    pub fn redo(&mut self, pages: &mut [Page]) -> Option<(usize, u32)> {
        self.seal();
        travel(&mut self.undone, &mut self.done, pages)
    }
}

fn travel(from: &mut Vec<Step>, to: &mut Vec<Step>, pages: &mut [Page]) -> Option<(usize, u32)> {
    let mut step = from.pop()?;
    let layer = pages.get_mut(step.page)?.find_mut(step.layer)?;
    step.value.swap(layer);
    let at = (step.page, step.layer);
    to.push(step);
    Some(at)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pages() -> [Page; 1] {
        [Page::for_test(vec![Layer::for_test(1)])]
    }

    fn position(pages: &[Page]) -> [f64; 2] {
        let transform = pages[0].layers[0].transform;
        [transform.tx, transform.ty]
    }

    fn move_to(history: &mut History, pages: &mut [Page], x: f64) -> bool {
        history.set(pages, 0, 1, &Property::Position([x, 0.0]))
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
        history.set(&mut pages, 0, 1, &Property::Opacity(0.5));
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
        assert!(!history.set(&mut pages, 0, 1, &Property::FontSize(12.0)));
        assert!(!history.set(&mut pages, 0, 1, &Property::Fill(0, Rgba([0.0; 4]))));
        assert_eq!(history.undo(&mut pages), None);
    }
}
