//! What a layer has that another reading of it does not: what a save has to write.

use super::{PaintList, Property, Role, effect_entries, effects};
use crate::{
    document::Layer,
    grids::LayoutGrid,
    layout::{Sizing, Stack},
    paint::{Fill, Rgba},
    props::Componentry,
    styles::StyleSlot,
};

/// A number as the file holds it: a `.fig` file writes a zero with no sign, which a mirrored
/// layer's transform has.
fn filed(value: f32) -> u32 {
    if value == 0.0 { 0 } else { value.to_bits() }
}

/// The properties a layer has other values of than `other`, with the layer's values. Numbers
/// compare as `f32`, which is what a `.fig` file holds them as.
pub(crate) fn differences(layer: &Layer, other: &Layer) -> Vec<Property> {
    #[expect(
        clippy::cast_possible_truncation,
        reason = "compared as the file holds it"
    )]
    let narrow = |pair: [f64; 2]| pair.map(|value| filed(value as f32));
    // The whole transform: a layer moved into a turned parent is turned back against it.
    #[expect(
        clippy::cast_possible_truncation,
        reason = "compared as the file holds it"
    )]
    let placed = |layer: &Layer| {
        let t = layer.transform;
        [t.a, t.b, t.c, t.d, t.tx, t.ty].map(|value| filed(value as f32))
    };
    let bits = |values: [f32; 4]| values.map(filed);
    // A scaled instance multiplies lengths saved in its component's units, which does not give
    // back every bit.
    let same_length = |a: f32, b: f32| (a - b).abs() <= a.abs().max(b.abs()) * 1e-5;
    let mut found = Vec::new();
    // First, so that the values written after it are those of a layer on or off its style.
    for slot in StyleSlot::ALL {
        let style = layer.styles.get(slot);
        if style != other.styles.get(slot) {
            found.push(Property::Linked(slot, style));
        }
    }
    // A style kept inside a scaled instance: the file decides whether the scale multiplies the
    // lengths it gives, by where the reference to it is held.
    let scaled = |slot| {
        layer.scales.is_some()
            && layer.styles.get(slot).is_some()
            && layer.styles.get(slot) == other.styles.get(slot)
    };
    if (layer.kind == "Symbol") != (other.kind == "Symbol") {
        found.push(Property::Component(Role::of(layer)));
    }
    let instance = layer.kind == "Instance";
    if let (true, Some(now), Some(was)) = (instance, layer.component, other.component)
        && now != was
    {
        found.push(Property::Swap(now));
    }
    // A frame made of an instance says nothing of properties.
    if instance == (other.kind == "Instance")
        && said(layer) != said(other)
        && (instance || !layer.in_instance)
    {
        found.push(Property::Componentry(
            layer.props.clone().unwrap_or_default(),
        ));
    }
    if layer.name != other.name {
        found.push(Property::Name(layer.name.clone()));
    }
    if layer.visible != other.visible {
        found.push(Property::Visible(layer.visible));
    }
    if filed(layer.opacity) != filed(other.opacity) {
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
        let (now, was) = (list.entries(layer), list.entries(other));
        let pairs = now.iter().zip(&was).enumerate();
        found.extend(
            pairs.filter_map(|(index, (now, was))| match (&now.fill, &was.fill) {
                (Fill::Solid(Rgba(a)), Fill::Solid(Rgba(b))) if bits(*a) != bits(*b) => {
                    Some(property(index, Rgba(*a)))
                }
                _ => None,
            }),
        );
    };
    paints(PaintList::Fills, Property::Fill);
    paints(PaintList::Strokes, Property::Stroke);
    let [now, was] = [layer, other].map(effect_entries);
    if now != was && !scaled(StyleSlot::Effect) {
        let sources = effects::sources(&now, &was, effects::same_effect);
        found.push(Property::Recast(sources));
    }
    if layer.grids != other.grids {
        let alike = |one: &LayoutGrid, other: &LayoutGrid| one.pattern == other.pattern;
        let sources = effects::sources(&layer.grids, &other.grids, alike);
        found.push(Property::Regrid(sources));
    }
    if layer.stroke_side != other.stroke_side {
        found.push(Property::StrokeSide(layer.stroke_side));
    }
    if layer.place.constraints != other.place.constraints {
        found.push(Property::Constraints(layer.place.constraints));
    }
    // An instance's layers mask as its component's do.
    if layer.mask != other.mask && !layer.in_instance {
        found.push(Property::Mask(layer.mask));
    }
    if layer.clips != other.clips {
        found.push(Property::Clips(layer.clips));
    }
    if let (Some(op), Some(was)) = (layer.boolean, other.boolean)
        && op != was
    {
        found.push(Property::Operation(op));
    }
    if !same_length(layer.stroke_weight, other.stroke_weight) {
        found.push(Property::StrokeWeight(layer.stroke_weight));
    }
    if let (Some(text), Some(other)) = (&layer.text, &other.text) {
        if text.characters != other.characters {
            found.push(Property::Characters(text.characters.clone()));
        }
        let styled = scaled(StyleSlot::Text);
        if !styled && !same_length(text.size, other.size) {
            found.push(Property::FontSize(text.size));
        }
        let [look, mut was] = [text.look(), other.look()];
        if styled {
            // Only the alignment is the layer's own.
            let mut aligned = look.clone();
            aligned.align = was.align;
            aligned.vertical_align = was.vertical_align;
            was = aligned;
        }
        if !look.says(&was) {
            found.push(Property::Relook(Box::new([look, was])));
        }
        let finish = text.finish();
        if !finish.says(&other.finish()) {
            found.push(Property::Typeset(Box::new(finish)));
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
    // Last: writing a layer's visibility or characters takes it off what binds them.
    if layer.bindings != other.bindings && !layer.in_instance && !other.in_instance {
        found.push(Property::Bindings(layer.bindings.clone()));
    }
    found
}

/// What a layer says of component properties, its assignments in one order whichever way they
/// were given.
fn said(layer: &Layer) -> Componentry {
    let mut held = layer.props.as_deref().cloned().unwrap_or_default();
    held.assignments.sort_by_key(|assignment| assignment.def);
    held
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
