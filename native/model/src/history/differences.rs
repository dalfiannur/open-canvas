//! What a layer has that another reading of it does not: what a save has to write.

use super::{PaintList, Property, Role, effects};
use crate::{
    document::Layer,
    layout::{Sizing, Stack},
    paint::{Fill, Rgba},
};

/// The properties a layer has other values of than `other`, with the layer's values. Numbers
/// compare as `f32`, which is what a `.fig` file holds them as.
pub(crate) fn differences(layer: &Layer, other: &Layer) -> Vec<Property> {
    #[expect(
        clippy::cast_possible_truncation,
        reason = "compared as the file holds it"
    )]
    let narrow = |pair: [f64; 2]| pair.map(|value| (value as f32).to_bits());
    // The whole transform: a layer moved into a turned parent is turned back against it.
    #[expect(
        clippy::cast_possible_truncation,
        reason = "compared as the file holds it"
    )]
    let placed = |layer: &Layer| {
        let t = layer.transform;
        [t.a, t.b, t.c, t.d, t.tx, t.ty].map(|value| (value as f32).to_bits())
    };
    let bits = |values: [f32; 4]| values.map(f32::to_bits);
    // A scaled instance multiplies lengths saved in its component's units, which does not give
    // back every bit.
    let same_length = |a: f32, b: f32| (a - b).abs() <= a.abs().max(b.abs()) * 1e-5;
    let mut found = Vec::new();
    if (layer.kind == "Symbol") != (other.kind == "Symbol") {
        found.push(Property::Component(Role::of(layer)));
    }
    if layer.name != other.name {
        found.push(Property::Name(layer.name.clone()));
    }
    if layer.visible != other.visible {
        found.push(Property::Visible(layer.visible));
    }
    if layer.opacity.to_bits() != other.opacity.to_bits() {
        found.push(Property::Opacity(layer.opacity));
    }
    if placed(layer) != placed(other) {
        found.push(Property::Position([layer.transform.tx, layer.transform.ty]));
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
    let mut paints = |list: PaintList, property: fn(usize, Rgba) -> Property| {
        if list.rearranged(layer, other) {
            found.push(Property::Repaint(list, list.sources(layer, other)));
            return;
        }
        let pairs = list.of(layer).iter().zip(list.of(other)).enumerate();
        found.extend(pairs.filter_map(|(index, pair)| match pair {
            (Fill::Solid(Rgba(a)), Fill::Solid(Rgba(b))) if bits(*a) != bits(*b) => {
                Some(property(index, Rgba(*a)))
            }
            _ => None,
        }));
    };
    paints(PaintList::Fills, Property::Fill);
    paints(PaintList::Strokes, Property::Stroke);
    if layer.effects != other.effects {
        let sources = effects::sources(&layer.effects, &other.effects);
        found.push(Property::Recast(sources));
    }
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
        let [look, was] = [text.look(), other.look()];
        if !look.says(&was) {
            found.push(Property::Relook(Box::new([look, was])));
        }
    }
    if layer.stack != other.stack && !same_stack(layer, other, same_length) {
        found.push(Property::Stack(layer.stack.clone()));
    }
    if layer.place.absolute != other.place.absolute {
        found.push(Property::Absolute(layer.place.absolute));
    }
    if (layer.place.min, layer.place.max) != (other.place.min, other.place.max) {
        found.push(Property::Limits {
            min: layer.place.min,
            max: layer.place.max,
        });
    }
    if layer.regular != other.regular
        && let Some(shape) = layer.regular
    {
        found.push(Property::Regular(shape));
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

/// Whether two auto layouts differ only by what scaling a length and back does to it.
fn same_stack(layer: &Layer, other: &Layer, same_length: impl Fn(f32, f32) -> bool) -> bool {
    let (Some(stack), Some(other)) = (layer.stack.as_deref(), other.stack.as_deref()) else {
        return false;
    };
    #[expect(
        clippy::cast_possible_truncation,
        reason = "compared as the file holds it"
    )]
    let same = |a: f64, b: f64| same_length(a as f32, b as f32);
    let lengths = |stack: &Stack| {
        let [top, right, bottom, left] = stack.padding;
        [stack.gap, stack.line_gap, top, right, bottom, left]
    };
    lengths(stack)
        .into_iter()
        .zip(lengths(other))
        .all(|(a, b)| same(a, b))
        && *stack
            == Stack {
                gap: stack.gap,
                line_gap: stack.line_gap,
                padding: stack.padding,
                ..other.clone()
            }
}
