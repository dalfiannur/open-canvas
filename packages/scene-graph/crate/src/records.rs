//! What the scene graph reads the same way from the fig crate's Kiwi records wherever it reads
//! them: ids, a variable value's data type, the effects the scene graph models, and the modes a
//! record sets.

use open_pencil_fig::index::guid_string;
use open_pencil_fig::model::{
    EffectType, GUID, NodeChange, VariableData, VariableDataType, VariableResolvedDataType,
};
use serde::Serialize;

use crate::variables::Id;

/// The scene graph's id for a record's GUID, `session:local`.
pub fn id_of(guid: &GUID) -> Id {
    guid_string(guid.packed())
}

/// The plugin id Open Canvas keeps its own state under (`OPEN_PENCIL_PLUGIN_ID`).
const PLUGIN_ID: &str = "open-pencil";

/// The value Open Canvas kept under `key` in the record's plugin data. Only the first entry for
/// the key counts, as `readNodeChangePluginData` finds it.
pub fn plugin_value<'a>(record: &'a NodeChange, key: &str) -> Option<&'a str> {
    record
        .plugin_data()?
        .iter()
        .find(|entry| {
            entry.plugin_id.as_deref() == Some(PLUGIN_ID) && entry.key.as_deref() == Some(key)
        })?
        .value
        .as_deref()
}

/// A text's or an auto-layout frame's direction Open Canvas kept under `key`, `AUTO` where it
/// kept none that reads as one.
pub fn plugin_direction(record: &NodeChange, key: &str) -> &'static str {
    match plugin_value(record, key) {
        Some("LTR") => "LTR",
        Some("RTL") => "RTL",
        _ => "AUTO",
    }
}

/// Whether a GUID is Figma's unset one, which clears a reference (`isUnsetGuid`).
pub fn is_unset_guid(guid: &GUID) -> bool {
    (guid.session_id, guid.local_id) == (u32::MAX, u32::MAX)
}

/// A saved number, unless it is NaN or infinite: the reader leaves one out, so a layer takes the
/// field's default (`withFiniteNumbers`).
pub fn finite(value: Option<f64>) -> Option<f64> {
    value.filter(|value| value.is_finite())
}

/// The name a schema gives an enum member, as the file writes it, for a value kept or reported
/// as the file wrote it.
pub fn kiwi_name(value: &impl Serialize) -> String {
    match serde_json::to_value(value) {
        Ok(serde_json::Value::String(name)) => name,
        _ => String::new(),
    }
}

/// What a variable value holds, as the reader tells it: by the data type it names, or by its
/// resolved type where it names none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DataType {
    Alias,
    Expression,
    Color,
    Boolean,
    String,
    Float,
    Easing,
    Other,
}

pub fn data_type(data: &VariableData) -> DataType {
    match (&data.data_type, &data.resolved_data_type) {
        (Some(ty), _) => match ty {
            VariableDataType::Alias => DataType::Alias,
            VariableDataType::Expression => DataType::Expression,
            VariableDataType::Color => DataType::Color,
            VariableDataType::Boolean => DataType::Boolean,
            VariableDataType::String => DataType::String,
            VariableDataType::Float => DataType::Float,
            VariableDataType::Easing => DataType::Easing,
            _ => DataType::Other,
        },
        (None, Some(ty)) => match ty {
            VariableResolvedDataType::Color => DataType::Color,
            VariableResolvedDataType::Boolean => DataType::Boolean,
            VariableResolvedDataType::String => DataType::String,
            VariableResolvedDataType::Float => DataType::Float,
            VariableResolvedDataType::Easing => DataType::Easing,
            _ => DataType::Other,
        },
        (None, None) => DataType::Other,
    }
}

/// The scene graph's name for an effect of this type, or none for a type it does not model, such
/// as a repeat (`modeledEffectType`).
pub fn modeled_effect_type(ty: Option<&EffectType>) -> Option<&'static str> {
    Some(match ty? {
        EffectType::DropShadow => "DROP_SHADOW",
        EffectType::InnerShadow => "INNER_SHADOW",
        EffectType::ForegroundBlur => "FOREGROUND_BLUR",
        EffectType::BackgroundBlur => "BACKGROUND_BLUR",
        EffectType::Glass => "GLASS",
        EffectType::Noise => "NOISE",
        EffectType::Grain => "TEXTURE",
        // A Figma shader effect, kept for Figma; Open Canvas draws the layer as it is.
        EffectType::Custom => "SHADER",
        _ => return None,
    })
}

/// Whether the scene graph models an effect of this type. Bindings name an effect by its index
/// among these, so every reader of a record's effects counts the same way
/// (`modeledEffectIndexes`).
pub fn is_modeled_effect(ty: Option<&EffectType>) -> bool {
    modeled_effect_type(ty).is_some()
}

/// Whether an effect is a shadow, which binds every property; any other binds its radius.
pub fn is_shadow(ty: Option<&EffectType>) -> bool {
    matches!(ty, Some(EffectType::DropShadow | EffectType::InnerShadow))
}

/// The modes a record sets, each a collection and the mode it is in; none for a record without
/// a mode map, and an entry without a mode, which takes the mode from above, left out.
pub fn modes_set(record: &NodeChange) -> Option<Vec<(Id, Id)>> {
    let entries = record.variable_mode_by_set_map()?.entries.as_ref()?;
    Some(
        entries
            .iter()
            .filter_map(|entry| {
                let set = entry.variable_set_id.as_ref()?.guid.as_ref()?;
                Some((id_of(set), id_of(entry.variable_mode_id.as_ref()?)))
            })
            .collect(),
    )
}
