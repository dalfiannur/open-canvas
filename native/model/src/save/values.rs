//! The values written into records: component property assignments, lengths, variable
//! bindings, and GUIDs.

use super::patch::styles::reference_of;
use open_pencil_fig::kiwi::{Malformed, Reader, Result};

use super::fields::{Fields, boolean, string, varuint};
use crate::{
    history::{EffectSource, PaintList, Property},
    layout::Stack,
    paint::{Effect, Shadow},
    text::{LineHeight, Look, Spacing},
};

/// Gives an instance's component property a layer's visibility or text.
pub(super) fn assign(holder: &mut Fields<'_>, definition: u64, property: &Property) -> Result<()> {
    let name = "componentPropAssignments";
    let mut assignments = holder.list(name)?;
    let id = guid_bytes(definition);
    let index = match assignments
        .iter()
        .position(|assignment| assignment.get("defID") == Some(&id[..]))
    {
        Some(index) => index,
        None => {
            let mut assignment = holder.blank(name)?;
            assignment.set("defID", id)?;
            assignments.push(assignment);
            assignments.len() - 1
        }
    };
    let assignment = &mut assignments[index];
    let mut value = assignment.blank("value")?;
    match property {
        Property::Visible(visible) => value.set("boolValue", boolean(*visible))?,
        Property::Characters(characters) => {
            let mut text = value.blank("textValue")?;
            text.set("characters", string(characters))?;
            value.set("textValue", text.encode())?;
        }
        Property::Swap(component) => value.set("guidValue", guid_bytes(*component))?,
        _ => return Err(Malformed),
    }
    assignment.set("value", value.encode())?;
    // The typed form of the old value would otherwise stand beside the new one.
    assignment.remove("varValue");
    holder.set_list(name, &assignments)
}

/// A length in the units a component holds it in, for an instance that shows it scaled.
pub(super) fn unscaled(property: &Property, scale: f32) -> Property {
    match property {
        Property::Radii(radii) => Property::Radii(radii.map(|radius| radius / scale)),
        Property::StrokeWeight(weight) => Property::StrokeWeight(weight / scale),
        Property::FontSize(size) => Property::FontSize(size / scale),
        Property::Relook(looks) => {
            let shrunk = |mut look: Look| {
                if let Some(LineHeight::Pixels(height)) = &mut look.line_height {
                    *height /= scale;
                }
                if let Spacing::Pixels(spacing) = &mut look.letter_spacing {
                    *spacing /= scale;
                }
                look
            };
            let [look, was] = (**looks).clone();
            Property::Relook(Box::new([shrunk(look), shrunk(was)]))
        }
        Property::Stack(Some(stack)) => {
            let scale = f64::from(scale);
            Property::Stack(Some(Box::new(Stack {
                gap: stack.gap / scale,
                line_gap: stack.line_gap / scale,
                padding: stack.padding.map(|room| room / scale),
                ..(**stack).clone()
            })))
        }
        Property::Recast(effects) => Property::Recast(
            effects
                .iter()
                .map(|&(effect, shown, source)| {
                    let source = match source {
                        EffectSource::Changed(at, was) => {
                            EffectSource::Changed(at, shrunk(was, scale))
                        }
                        other => other,
                    };
                    (shrunk(effect, scale), shown, source)
                })
                .collect(),
        ),
        other => other.clone(),
    }
}

/// The lengths of an effect in the units of a component an instance shows `scale` times as large.
fn shrunk(effect: Effect, scale: f32) -> Effect {
    let cast = |shadow: Shadow| Shadow {
        offset: shadow.offset.map(|length| length / scale),
        radius: shadow.radius / scale,
        spread: shadow.spread / scale,
        color: shadow.color,
    };
    match effect {
        Effect::DropShadow { shadow, behind } => Effect::DropShadow {
            shadow: cast(shadow),
            behind,
        },
        Effect::InnerShadow(shadow) => Effect::InnerShadow(cast(shadow)),
        Effect::LayerBlur(radius) => Effect::LayerBlur(radius / scale),
        Effect::BackgroundBlur(radius) => Effect::BackgroundBlur(radius / scale),
    }
}

/// The field a property is written in, for one written in a single field.
pub(super) fn field_of(property: &Property) -> Option<&'static str> {
    Some(match property {
        Property::Name(_) => "name",
        Property::Visible(_) => "visible",
        Property::Opacity(_) => "opacity",
        Property::Position(_) => "transform",
        Property::Size(_) => "size",
        Property::Radii(_) => "cornerRadius",
        Property::Linked(slot, _) => reference_of(*slot),
        Property::Swap(_) => "overriddenSymbolID",
        Property::Componentry(_) => "componentPropAssignments",
        Property::Bindings(_) => "parameterConsumptionMap",
        Property::Fill(..)
        | Property::Repaint(PaintList::Fills, _)
        | Property::Shown(PaintList::Fills, ..) => "fillPaints",
        Property::Stroke(..)
        | Property::Repaint(PaintList::Strokes, _)
        | Property::Shown(PaintList::Strokes, ..) => "strokePaints",
        Property::StrokeSide(_) => "strokeAlign",
        Property::Clips(_) => "frameMaskDisabled",
        Property::Mask(_) => "mask",
        Property::Operation(_) => "booleanOperation",
        Property::StrokeWeight(_) => "strokeWeight",
        Property::Recast(_) => "effects",
        Property::Regrid(_) => "layoutGrids",
        Property::Characters(_) => "textData",
        Property::FontSize(_) => "fontSize",
        Property::Order(_)
        | Property::Sizing(_)
        | Property::Cell(_)
        | Property::Bounds { .. }
        | Property::Transform(_)
        | Property::Component(_)
        | Property::Removed(_)
        | Property::Moved(_)
        | Property::Paint(_)
        | Property::Effects(_)
        | Property::Grids(_)
        | Property::Constraints(_)
        | Property::PageName(_)
        | Property::PageColor(_)
        | Property::PageRemoved(_)
        | Property::PagePosition(_)
        | Property::Stack(_)
        | Property::Absolute(_)
        | Property::Regular(_)
        | Property::Limits { .. }
        | Property::Look(_)
        | Property::Relook(_)
        | Property::Paints(..)
        | Property::Typeset(_)
        | Property::Style(_) => {
            return None;
        }
    })
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "a .fig file holds these as f32"
)]
pub(super) fn narrow(value: f64) -> f32 {
    value as f32
}

/// Removes the variable bindings of these variable fields, whose values would replace the one set.
pub(super) fn unbind(fields: &mut Fields<'_>, bound: &[&str]) -> Result<()> {
    for name in ["variableConsumptionMap", "parameterConsumptionMap"] {
        if fields.get(name).is_none() {
            continue;
        }
        let mut map = fields.child(name)?;
        let mut entries = map.list("entries")?;
        let before = entries.len();
        entries.retain(|entry| {
            !bound.iter().any(|field| {
                entry.member("variableField", field).is_some_and(|value| {
                    let mut bytes = Vec::new();
                    varuint(&mut bytes, value);
                    entry.get("variableField") == Some(&bytes[..])
                })
            })
        });
        if entries.len() == before {
            continue;
        }
        if entries.is_empty() {
            fields.remove(name);
        } else {
            map.set_list("entries", &entries)?;
            fields.set(name, map.encode())?;
        }
    }
    Ok(())
}

pub(super) fn guid_bytes(guid: u64) -> Vec<u8> {
    let mut bytes = Vec::new();
    let [s0, s1, s2, s3, l0, l1, l2, l3] = guid.to_be_bytes();
    varuint(&mut bytes, u32::from_be_bytes([s0, s1, s2, s3]));
    varuint(&mut bytes, u32::from_be_bytes([l0, l1, l2, l3]));
    bytes
}

pub(super) fn guids_of(path: &Fields<'_>) -> Result<Vec<u64>> {
    let Some(bytes) = path.get("guids") else {
        return Ok(Vec::new());
    };
    let mut reader = Reader::new(bytes);
    let length = reader.varuint()?;
    (0..length).map(|_| reader.guid()).collect()
}
