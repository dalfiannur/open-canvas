//! The runs of characters a text styles differently from the rest, as `importStyleRuns` reads
//! them from the text's style override table (`packages/fig/src/node-change/style/runs.ts`): the
//! font, size, spacing, decoration, fills, case, link, shared styles, and variable bindings a
//! range sets for itself. The TypeScript stays the reference, and
//! `packages/fig/tests/crate/layers.test.ts` compares the two.

use std::collections::BTreeMap;

use open_pencil_fig::model::{Hyperlink, NodeChange};
use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::bindings::{range_paint_bindings, text_run_bindings};
use crate::layout::style_ref;
use crate::paint::convert_fills;
use crate::records::{id_of, is_unset_guid, kiwi_name, plugin_value};
use crate::text::{
    decoration_name, font_features, font_variations, letter_spacing_of, line_height_of, saved_face,
};

/// The text cases a range can set for itself (`TEXT_CASES`).
const TEXT_CASES: &[&str] = &[
    "ORIGINAL",
    "UPPER",
    "LOWER",
    "TITLE",
    "SMALL_CAPS",
    "SMALL_CAPS_FORCED",
];

/// The characters from `start` that share one style, with what that style sets.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StyleRun {
    start: usize,
    length: usize,
    style: Map<String, Value>,
}

/// A link Figma keeps on characters: to a URL, or to a node by its GUID (`importHyperlink`).
fn hyperlink(link: Option<&Hyperlink>) -> Option<Value> {
    let link = link?;
    if let Some(url) = link.url.as_deref().filter(|url| !url.is_empty()) {
        return Some(json!({ "type": "URL", "value": url }));
    }
    let guid = link.guid.as_ref().filter(|guid| !is_unset_guid(guid))?;
    Some(json!({ "type": "NODE", "value": id_of(guid) }))
}

/// The bindings Open Canvas kept for the range whose style has this id, on the text's own plugin
/// data, where Figma has no field for them (`textRunBindings`): a binding is dropped unless it
/// is a string, and the whole entry unless it is an object.
fn saved_bindings(text: &NodeChange, style_id: u32) -> BTreeMap<String, String> {
    let Some(Value::Object(saved)) =
        plugin_value(text, "textRunBindings").and_then(|value| serde_json::from_str(value).ok())
    else {
        return BTreeMap::new();
    };
    let Some(Value::Object(bound)) = saved.get(&style_id.to_string()) else {
        return BTreeMap::new();
    };
    bound
        .iter()
        .filter_map(|(field, variable)| Some((field.clone(), variable.as_str()?.to_owned())))
        .collect()
}

/// What a range refers to beyond its look: its case, link, styles, and bindings. A style the
/// text uses itself is the range's own only when the range names another
/// (`applyRangeReferences`).
fn apply_references(style: &mut Map<String, Value>, own: &NodeChange, text: &NodeChange) {
    if let Some(case) = own
        .text_case()
        .map(kiwi_name)
        .filter(|case| TEXT_CASES.contains(&case.as_str()))
    {
        style.insert("textCase".into(), json!(case));
    }
    if let Some(link) = hyperlink(own.hyperlink()) {
        style.insert("hyperlink".into(), link);
    }
    for (key, own_style, text_style) in [
        (
            "textStyleId",
            own.style_id_for_text(),
            text.style_id_for_text(),
        ),
        (
            "fillStyleId",
            own.style_id_for_fill(),
            text.style_id_for_fill(),
        ),
    ] {
        let Some(own_style) = own_style else {
            continue;
        };
        let id = style_ref(Some(own_style));
        if id != style_ref(text_style) {
            style.insert(key.into(), json!(id));
        }
    }
    let mut bound: BTreeMap<String, String> = own
        .style_id()
        .map(|id| saved_bindings(text, id))
        .unwrap_or_default();
    bound.extend(
        text_run_bindings(own)
            .into_iter()
            .map(|(field, variable)| (field.to_owned(), variable)),
    );
    bound.extend(range_paint_bindings(own));
    if !bound.is_empty() {
        style.insert("boundVariables".into(), json!(bound));
    }
}

fn apply_decoration(style: &mut Map<String, Value>, own: &NodeChange) {
    if let Some(decoration) = own.text_decoration() {
        style.insert("textDecoration".into(), json!(decoration_name(decoration)));
    }
    if let Some(kind) = own.text_decoration_style() {
        style.insert("textDecorationStyle".into(), json!(kiwi_name(kind)));
    }
    if let Some(thickness) = own.text_decoration_thickness() {
        style.insert("textDecorationThickness".into(), json!(thickness.value));
    }
    if let Some(skip) = own.text_decoration_skip_ink() {
        style.insert("textDecorationSkipInk".into(), json!(skip));
    }
    if let Some(offset) = own.text_underline_offset() {
        style.insert("textUnderlineOffset".into(), json!(offset.value));
    }
    let fills = convert_fills(own.text_decoration_fill_paints());
    if !fills.is_empty() {
        style.insert("textDecorationFills".into(), json!(fills));
    }
}

/// What one entry of the override table sets for its range (`convertStyleOverride`).
fn convert_override(own: &NodeChange, text: &NodeChange) -> Map<String, Value> {
    let mut style = Map::new();
    if let Some(font) = own.font_name() {
        let (weight, italic) = saved_face(text, font);
        style.insert("fontFamily".into(), json!(font.family));
        style.insert("fontWeight".into(), json!(weight));
        style.insert("italic".into(), json!(italic));
        style.insert(
            "fontStyle".into(),
            json!(Some(&font.style).filter(|name| !name.is_empty())),
        );
    }
    if let Some(size) = own.font_size() {
        style.insert("fontSize".into(), json!(size));
    }
    let variations = font_variations(own);
    if !variations.is_empty() {
        style.insert("fontVariations".into(), json!(variations));
    }
    // Figma detaches a range's optical size from its font size in the range's own override.
    if let Some(detach) = own.detach_optical_size_from_font_size() {
        style.insert("opticalSizeFromFontSize".into(), json!(!detach));
    }
    let features = font_features(own);
    if !features.is_empty() {
        style.insert("fontFeatures".into(), json!(features));
    }
    if let Some(spacing) = own.letter_spacing() {
        style.insert("letterSpacing".into(), json!(letter_spacing_of(spacing)));
    }
    if let Some(height) = own.line_height() {
        // A run in auto lines up at its own font's height, even in text with a fixed one.
        style.insert("lineHeight".into(), json!(line_height_of(height)));
    }
    apply_decoration(&mut style, own);
    // An empty list is the range's own: Figma draws a range whose fills were all removed as
    // nothing.
    if own.fill_paints().is_some() {
        style.insert("fills".into(), json!(convert_fills(own.fill_paints())));
    }
    apply_references(&mut style, own, text);
    style
}

/// A text's style runs (`importStyleRuns`).
pub fn style_runs(text: &NodeChange) -> Vec<StyleRun> {
    let data = text.text_data();
    let link = hyperlink(text.hyperlink());
    let length = data
        .and_then(|data| data.characters.as_deref())
        .map_or(0, |characters| characters.encode_utf16().count());
    let mut styles: BTreeMap<u32, Map<String, Value>> = BTreeMap::new();
    for own in data
        .and_then(|data| data.style_override_table.as_deref())
        .unwrap_or_default()
    {
        // Characters with style 0 have the text's own.
        let Some(id) = own.style_id().filter(|id| *id != 0) else {
            continue;
        };
        let style = convert_override(own, text);
        if !style.is_empty() {
            styles.insert(id, style);
        }
    }
    let saved = data
        .and_then(|data| data.character_style_ids.as_deref())
        .unwrap_or_default();
    let ids: Vec<u32> = match &link {
        // A link the text keeps for itself goes on every character, apart from those that name
        // their own: the model keeps links on ranges only.
        Some(link) => {
            for style in styles.values_mut() {
                style.entry("hyperlink").or_insert_with(|| link.clone());
            }
            styles.insert(0, Map::from_iter([("hyperlink".to_owned(), link.clone())]));
            (0..length)
                .map(|index| saved.get(index).copied().unwrap_or(0))
                .collect()
        }
        None => saved.to_vec(),
    };
    if ids.is_empty() || styles.is_empty() {
        return Vec::new();
    }
    let mut runs = Vec::new();
    let mut start = 0;
    for end in 1..=ids.len() {
        if end == ids.len() || ids[end] != ids[start] {
            if let Some(style) = styles.get(&ids[start]) {
                runs.push(StyleRun {
                    start,
                    length: end - start,
                    style: style.clone(),
                });
            }
            start = end;
        }
    }
    runs
}
