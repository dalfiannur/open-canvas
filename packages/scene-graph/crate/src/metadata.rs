//! What a layer's record keeps beside its drawing, as `nodeChangeToProps` gives it
//! (`packages/fig/src/node-change/convert.ts`): the variable modes it sets, its plugin data and
//! relaunch data, the library asset it came from, its status, and its export settings. Open Canvas
//! keeps its own state in plugin data, which a value that does not read as its field's schema
//! leaves out, as `readNodeChangePluginData` does. The TypeScript stays the reference, and
//! `packages/fig/tests/crate/layers.test.ts` compares the two.

use std::collections::BTreeMap;

use open_pencil_fig::model::{
    ExportConstraintType, ExportSettings, ImageType, NodeChange, PluginData, PluginRelaunchData,
};
use serde::Serialize;
use serde_json::Value;

use crate::records::{kiwi_name, modes_set};

/// The plugin id Open Canvas keeps its own state under (`OPEN_PENCIL_PLUGIN_ID`).
const PLUGIN_ID: &str = "open-pencil";

/// The longest library layer id plugin data keeps.
const MAX_LIBRARY_LAYER_ID: usize = 1024;

/// The scale an export may ask for (`MIN_EXPORT_SCALE`, `MAX_EXPORT_SCALE`).
const EXPORT_SCALES: (f64, f64) = (0.01, 1024.0);

/// The id of the status Figma's Ready for dev shows as (`FIGMA_STATUS_STATE_IDS`).
const READY_FOR_DEV: &str = "ready-for-dev";
const COMPLETED: &str = "completed";

/// One entry of a layer's plugin data.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginDataEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    plugin_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    value: Option<String>,
}

/// A command a plugin relaunches the layer with.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelaunchEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    plugin_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    is_deleted: Option<bool>,
}

/// Where a layer's library asset came from (`LibraryAssetSource`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySource {
    identity: LibraryIdentity,
    source_node_id: Option<String>,
    read_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    content_hash: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct LibraryIdentity {
    library_id: String,
    asset_key: String,
    revision_id: String,
}

/// A size an export asks for in place of a scale.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ExportSize {
    #[serde(rename = "type")]
    kind: &'static str,
    value: f64,
}

/// One export a layer is set up for (`ExportSetting`); an option left out is Figma's default.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSetting {
    scale: f64,
    format: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<ExportSize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    suffix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    contents_only: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    use_absolute_bounds: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    color_profile: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    svg_outline_text: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    svg_id_attribute: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    svg_simplify_stroke: Option<bool>,
}

/// What a record keeps beside its drawing, by the scene graph's names for it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    pub variable_modes: BTreeMap<String, String>,
    pub plugin_data: Vec<PluginDataEntry>,
    pub plugin_relaunch_data: Vec<RelaunchEntry>,
    pub library_source: Option<LibrarySource>,
    pub library_layer_id: Option<String>,
    pub status: Option<String>,
    pub export_settings: Vec<ExportSetting>,
}

/// The modes a record sets, by collection (`extractVariableModes`); a later entry for a collection
/// replaces an earlier one.
fn variable_modes(record: &NodeChange) -> BTreeMap<String, String> {
    modes_set(record).unwrap_or_default().into_iter().collect()
}

/// The first value the record keeps under one of Open Canvas's plugin-data keys
/// (`readNodeChangePluginData`).
fn open_pencil_value<'a>(record: &'a NodeChange, key: &str) -> Option<&'a str> {
    record
        .plugin_data()?
        .iter()
        .find(|entry| {
            entry.plugin_id.as_deref() == Some(PLUGIN_ID) && entry.key.as_deref() == Some(key)
        })?
        .value
        .as_deref()
}

fn plugin_data(entry: &PluginData) -> PluginDataEntry {
    PluginDataEntry {
        plugin_id: entry.plugin_id.clone(),
        key: entry.key.clone(),
        value: entry.value.clone(),
    }
}

fn relaunch_entry(entry: &PluginRelaunchData) -> RelaunchEntry {
    RelaunchEntry {
        plugin_id: entry.plugin_id.clone(),
        command: entry.command.clone(),
        message: entry.message.clone(),
        is_deleted: entry.is_deleted,
    }
}

fn json_object(value: &Value) -> Option<&serde_json::Map<String, Value>> {
    value.as_object()
}

fn string_of<'a>(object: &'a serde_json::Map<String, Value>, key: &str) -> Option<&'a str> {
    object.get(key)?.as_str()
}

fn library_source(record: &NodeChange) -> Option<LibrarySource> {
    let value: Value = serde_json::from_str(open_pencil_value(record, "librarySource")?).ok()?;
    let object = json_object(&value)?;
    let identity = json_object(object.get("identity")?)?;
    Some(LibrarySource {
        identity: LibraryIdentity {
            library_id: string_of(identity, "libraryId")?.to_owned(),
            asset_key: string_of(identity, "assetKey")?.to_owned(),
            revision_id: string_of(identity, "revisionId")?.to_owned(),
        },
        source_node_id: string_of(object, "sourceNodeId").map(str::to_owned),
        read_only: object.get("readOnly") == Some(&Value::Bool(true)),
        content_hash: string_of(object, "contentHash").map(str::to_owned),
    })
}

/// A string of plugin data kept as JSON, which must be one and fit `longest` UTF-16 units.
fn json_string(record: &NodeChange, key: &str, longest: usize) -> Option<String> {
    match serde_json::from_str(open_pencil_value(record, key)?).ok()? {
        Value::String(text) if !text.is_empty() && text.encode_utf16().count() <= longest => {
            Some(text)
        }
        _ => None,
    }
}

/// A record's status: Open Canvas's plugin data counts while Figma's `sectionStatusInfo` still
/// agrees with it, and Figma's counts once it does not (`extractNodeStatus`).
fn status(record: &NodeChange) -> Option<String> {
    let figma = match record
        .section_status_info()
        .and_then(|info| info.status.as_ref())
        .map(kiwi_name)
        .as_deref()
    {
        Some("BUILD") => Some(READY_FOR_DEV),
        Some("COMPLETED") => Some(COMPLETED),
        _ => None,
    };
    let figma_of = |id: &str| match id {
        READY_FOR_DEV => Some(READY_FOR_DEV),
        COMPLETED => Some(COMPLETED),
        _ => None,
    };
    match json_string(record, "status", usize::MAX) {
        Some(stored) if figma_of(&stored) == figma => Some(stored),
        _ => figma.map(str::to_owned),
    }
}

/// The format an image type exports as, for those the scene graph models (`mapNativeImageType`).
fn native_format(image_type: Option<&ImageType>) -> Option<&'static str> {
    Some(match kiwi_name(image_type?).as_str() {
        "PNG" => "png",
        "JPEG" => "jpg",
        "SVG" => "svg",
        "PDF" => "pdf",
        "LOTTIE" => "lottie",
        "DOTLOTTIE" => "dotlottie",
        _ => return None,
    })
}

/// Figma's export options as the model keeps them (`exportSettingFromNative`); an option left
/// out or at Figma's default is left out, as `compactExportSetting` leaves it.
fn native_export(entry: &ExportSettings) -> Option<ExportSetting> {
    let format = native_format(entry.image_type.as_ref())?;
    let constraint = entry.constraint.as_ref();
    if constraint.is_some_and(|constraint| !constraint.value.is_finite()) {
        return None;
    }
    let kind = constraint
        .map(|constraint| match &constraint.r#type {
            ExportConstraintType::ContentWidth => "CONTENT_WIDTH",
            ExportConstraintType::ContentHeight => "CONTENT_HEIGHT",
            _ => "CONTENT_SCALE",
        })
        .unwrap_or("CONTENT_SCALE");
    let value = constraint.map(|constraint| constraint.value);
    let size = match (kind, value) {
        ("CONTENT_WIDTH", Some(value)) => Some(ExportSize {
            kind: "WIDTH",
            value,
        }),
        ("CONTENT_HEIGHT", Some(value)) => Some(ExportSize {
            kind: "HEIGHT",
            value,
        }),
        _ => None,
    };
    let scale = match (kind, value) {
        ("CONTENT_SCALE", Some(value)) => value.clamp(EXPORT_SCALES.0, EXPORT_SCALES.1),
        _ => 1.0,
    };
    let unless = |value: Option<bool>, default: bool| value.filter(|value| *value != default);
    Some(ExportSetting {
        scale,
        format: format.to_owned(),
        size,
        suffix: entry.suffix.clone().filter(|suffix| !suffix.is_empty()),
        contents_only: unless(entry.contents_only, true),
        use_absolute_bounds: unless(entry.use_absolute_bounds, false),
        color_profile: match entry.color_profile.as_ref().map(kiwi_name).as_deref() {
            Some(name @ ("SRGB" | "DISPLAY_P3_V4")) => Some(name.to_owned()),
            _ => None,
        },
        svg_outline_text: unless(entry.svg_outline_text, true),
        svg_id_attribute: match entry.svg_id_mode.as_ref().map(kiwi_name).as_deref() {
            Some("ALWAYS") => Some(true),
            _ => None,
        },
        svg_simplify_stroke: unless(entry.svg_force_stroke_masks.map(|forced| !forced), true),
    })
}

/// Export settings Open Canvas saved as plugin data: every entry must be valid, or the whole
/// value is ignored in favour of the native settings (`exportSettingsSchema`).
fn saved_exports(text: &str) -> Option<Vec<ExportSetting>> {
    let Value::Array(entries) = serde_json::from_str(text).ok()? else {
        return None;
    };
    entries.iter().map(saved_export).collect()
}

fn saved_export(entry: &Value) -> Option<ExportSetting> {
    let object = json_object(entry)?;
    let number = |value: &Value| value.as_f64().filter(|number| number.is_finite());
    let flag = |key: &str| match object.get(key) {
        None => Some(None),
        Some(Value::Bool(flag)) => Some(Some(*flag)),
        Some(_) => None,
    };
    let format = string_of(object, "format").filter(|format| {
        matches!(
            *format,
            "png"
                | "jpg"
                | "webp"
                | "svg"
                | "pdf"
                | "lottie"
                | "dotlottie"
                | "pptx"
                | "drawio"
                | "md"
                | "design-md"
                | "spec"
        )
    })?;
    let size = match object.get("size") {
        None => None,
        Some(size) => {
            let size = json_object(size)?;
            Some(ExportSize {
                kind: match string_of(size, "type")? {
                    "WIDTH" => "WIDTH",
                    "HEIGHT" => "HEIGHT",
                    _ => return None,
                },
                value: number(size.get("value")?)?,
            })
        }
    };
    let text = |key: &str| match object.get(key) {
        None => Some(None),
        Some(Value::String(text)) => Some(Some(text.clone())),
        Some(_) => None,
    };
    Some(ExportSetting {
        scale: number(object.get("scale")?)?.clamp(EXPORT_SCALES.0, EXPORT_SCALES.1),
        format: format.to_owned(),
        size,
        suffix: text("suffix")?,
        contents_only: flag("contentsOnly")?,
        use_absolute_bounds: flag("useAbsoluteBounds")?,
        color_profile: match text("colorProfile")? {
            Some(name) if matches!(name.as_str(), "DOCUMENT" | "SRGB" | "DISPLAY_P3_V4") => {
                Some(name)
            }
            Some(_) => return None,
            None => None,
        },
        svg_outline_text: flag("svgOutlineText")?,
        svg_id_attribute: flag("svgIdAttribute")?,
        svg_simplify_stroke: flag("svgSimplifyStroke")?,
    })
}

fn export_settings(record: &NodeChange) -> Vec<ExportSetting> {
    if let Some(saved) = open_pencil_value(record, "exportSettings").and_then(saved_exports) {
        return saved;
    }
    record
        .export_settings()
        .map(|entries| entries.iter().filter_map(native_export).collect())
        .unwrap_or_default()
}

/// What a record keeps beside its drawing.
#[must_use]
pub fn metadata(record: &NodeChange) -> Metadata {
    Metadata {
        variable_modes: variable_modes(record),
        plugin_data: record
            .plugin_data()
            .map(|entries| entries.iter().map(plugin_data).collect())
            .unwrap_or_default(),
        plugin_relaunch_data: record
            .plugin_relaunch_data()
            .map(|entries| entries.iter().map(relaunch_entry).collect())
            .unwrap_or_default(),
        library_source: library_source(record),
        library_layer_id: json_string(record, "libraryLayer", MAX_LIBRARY_LAYER_ID),
        status: status(record),
        export_settings: export_settings(record),
    }
}
