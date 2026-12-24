//! The variables a record binds, as the layer keeps them: `boundVariables` by field path, and the
//! unit conversion each bound number records (`extractBoundVariables` in
//! `packages/fig/src/node-change/plugin-data.ts`, `sourceVariableBindingScales` in
//! `packages/fig/src/node-change/variable/bindings.ts`). Unlike the bindings a document pass
//! applies, these read a keyframed field as the value it holds when nothing animates it, and
//! start from the bindings Open Canvas kept in plugin data for fields Figma has none for.

use std::collections::BTreeMap;

use open_pencil_fig::model::{
    ExpressionFunction, NodeChange, StyleType, VariableData, VariableDataMapEntry,
    VariableDataType, VariableField, VariableResolvedDataType,
};
use serde_json::Value;

use super::fields::{Field, PaintList, Target};
use super::read::{
    Binding, consumption_entries, effect_bindings, entry_field, linear, named_variable,
};
use crate::records::{id_of, plugin_value};
use crate::variables::Id;

/// How far a multiplier may drift from one and still be the unit (`FLOAT32_TOLERANCE`).
const UNIT_TOLERANCE: f64 = 1e-6;

/// What a field holds when nothing animates it. Figma wraps an animated field's value in a
/// `KEYFRAME` expression whose first argument is that value (`staticVariableData`).
fn static_data(data: Option<&VariableData>) -> Option<&VariableData> {
    let data = data?;
    let expression = data
        .value
        .as_deref()
        .and_then(|value| value.expression_value.as_deref());
    match expression {
        Some(expression)
            if expression.expression_function == Some(ExpressionFunction::Keyframe) =>
        {
            expression.expression_arguments.as_deref()?.first()
        }
        _ => Some(data),
    }
}

/// A layer field's binding an entry gives, with the constant it is multiplied by
/// (`resolveVariableConsumptionEntry`). An entry the reader cannot decode binds nothing.
fn field_binding(entry: &VariableDataMapEntry) -> Option<(Field, Id, f64)> {
    let field = entry_field(entry)?;
    let data = static_data(entry.variable_data.as_deref())?;
    let linear = linear(data, 0).ok()??;
    Some((field, linear.reference??, linear.multiplier))
}

/// The text style field an entry binds where a layer's table has none (`textStyleBindingField`).
fn text_style_field(entry: &VariableDataMapEntry) -> Option<&'static str> {
    match entry.variable_field.as_ref()? {
        VariableField::FontStyle => Some(
            if entry
                .variable_data
                .as_deref()
                .and_then(|data| data.resolved_data_type.as_ref())
                == Some(&VariableResolvedDataType::Float)
            {
                "fontWeight"
            } else {
                "fontStyle"
            },
        ),
        VariableField::ParagraphSpacing => Some("paragraphSpacing"),
        VariableField::ParagraphIndent => Some("paragraphIndent"),
        _ => None,
    }
}

/// The scene fields an entry speaks for: a layer's field, and for a text style the face and
/// paragraph fields too; `FONT_STYLE` stands for the face whether bound by style or weight
/// (`consumptionEntryFields`).
fn entry_fields(entry: &VariableDataMapEntry, text_style: bool) -> Vec<&'static str> {
    if let Some(field) = entry_field(entry) {
        return vec![field.name()];
    }
    if !text_style {
        return Vec::new();
    }
    if entry.variable_field == Some(VariableField::FontStyle) {
        return vec!["fontStyle", "fontWeight"];
    }
    text_style_field(entry).into_iter().collect()
}

/// The bindings Open Canvas kept in plugin data for fields Figma has none for: the entries that
/// are text, of an object that is one.
fn saved_bindings(record: &NodeChange) -> BTreeMap<String, String> {
    let Some(Value::Object(saved)) =
        plugin_value(record, "boundVariables").and_then(|value| serde_json::from_str(value).ok())
    else {
        return BTreeMap::new();
    };
    saved
        .into_iter()
        .filter_map(|(field, variable)| Some((field, variable.as_str()?.to_owned())))
        .collect()
}

/// Whether paints or effects the record has decide this field's binding, rather than its
/// plugin data: an instance's copy pairs its component's plugin data with paints or effects an
/// override set, so the plugin data can name a binding they dropped.
fn decided_by_paints(record: &NodeChange, field: &str) -> bool {
    let target = |prefix: &str, properties: &[&str]| {
        field
            .strip_prefix(prefix)
            .and_then(|rest| rest.split_once('/'))
            .is_some_and(|(index, property)| {
                !index.is_empty()
                    && index.bytes().all(|digit| digit.is_ascii_digit())
                    && properties.contains(&property)
            })
    };
    if target(
        "effects/",
        &["color", "radius", "spread", "offsetX", "offsetY"],
    ) {
        return record.effects().is_some();
    }
    if target("fills/", &["color"]) {
        return record.fill_paints().is_some();
    }
    target("strokes/", &["color"]) && record.stroke_paints().is_some()
}

/// A record's bound variables by field path: a layer field's name, `fills/0/color`, or
/// `effects/0/radius`.
#[must_use]
pub fn bound_variables(record: &NodeChange) -> BTreeMap<String, String> {
    let text_style = record.style_type() == Some(&StyleType::Text);
    let mut bound = saved_bindings(record);
    bound.retain(|field, _| !decided_by_paints(record, field));
    for entry in consumption_entries(record) {
        let binding = field_binding(entry)
            .map(|(field, variable, _)| (field.name(), variable))
            .or_else(|| {
                let field = text_style.then(|| text_style_field(entry)).flatten()?;
                let variable = named_variable(entry.variable_data.as_deref()?)?;
                Some((field, variable))
            });
        let references = matches!(
            entry
                .variable_data
                .as_deref()
                .and_then(|data| data.data_type.as_ref()),
            Some(VariableDataType::Alias | VariableDataType::Expression)
        );
        // A face binds by style or by weight, so the record's FONT_STYLE replaces the other one.
        if binding.is_some() || (entry.variable_field.is_some() && !references) {
            for field in entry_fields(entry, text_style) {
                bound.remove(field);
            }
        }
        if let Some((field, variable)) = binding {
            bound.insert(field.to_owned(), variable);
        }
    }
    for list in PaintList::ALL {
        for (index, paint) in list.of(record).into_iter().flatten().enumerate() {
            let alias = static_data(paint.color_var.as_deref())
                .and_then(|data| data.value.as_deref())
                .and_then(|value| value.alias.as_deref())
                .and_then(|alias| alias.guid.as_ref());
            if let Some(guid) = alias {
                bound.insert(Target::Paint { list, index }.key(), id_of(guid));
            }
        }
    }
    for binding in effect_bindings(record) {
        bound.insert(binding.target.key(), binding.variable);
    }
    bound
}

/// The unit conversion each bound number records: its multiplier, opacity as a fraction of a
/// percentage, and an effect's constant where it is not one
/// (`sourceVariableBindingScales`).
#[must_use]
pub fn binding_scales(record: &NodeChange) -> BTreeMap<String, f64> {
    let mut scales = BTreeMap::new();
    for entry in consumption_entries(record) {
        if let Some((field, _, multiplier)) = field_binding(entry)
            && field.is_numeric()
        {
            let unit = if field == Field::Opacity { 0.01 } else { 1.0 };
            scales.insert(field.name().to_owned(), multiplier * unit);
        }
    }
    for Binding {
        target, multiplier, ..
    } in effect_bindings(record)
    {
        if let Target::Effect { .. } = target
            && (multiplier - 1.0).abs() > UNIT_TOLERANCE
        {
            scales.insert(target.key(), multiplier);
        }
    }
    scales
}
