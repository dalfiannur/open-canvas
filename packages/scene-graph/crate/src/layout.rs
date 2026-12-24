//! A layer's auto layout and the styles it takes its paints from, as `nodeChangeToProps` gives
//! them (`packages/fig/src/node-change/convert.ts`): the stack mode and its sizing, spacing,
//! padding, and alignment, what a child asks of its stack, the shared styles a layer follows, and
//! the shared style a layer is. The TypeScript stays the reference, and
//! `packages/fig/tests/crate/layers.test.ts` compares the two.

use open_pencil_fig::model::{NodeChange, StyleId};
use serde::Serialize;

use crate::records::{finite, id_of, is_unset_guid, kiwi_name, plugin_direction};

/// The `stackLayoutVersion` from which a frame is never smaller than its padding
/// (`PADDING_HOLDS_SIZE_LAYOUT_VERSION`).
const PADDING_HOLDS_SIZE_LAYOUT_VERSION: u32 = 1;

/// A layer's auto layout, by the scene graph's names for it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StackLayout {
    pub layout_mode: &'static str,
    pub item_spacing: f64,
    pub padding_top: f64,
    pub padding_bottom: f64,
    pub padding_left: f64,
    pub padding_right: f64,
    pub primary_axis_sizing: &'static str,
    pub counter_axis_sizing: &'static str,
    pub primary_axis_align: &'static str,
    pub counter_axis_align: &'static str,
    pub layout_wrap: &'static str,
    /// `None` while the space between wrapped lines follows the item spacing.
    pub counter_axis_spacing: Option<f64>,
    pub layout_positioning: &'static str,
    pub layout_grow: f64,
    pub layout_align_self: &'static str,
    pub counter_axis_align_content: &'static str,
    pub item_reverse_z_index: bool,
    pub strokes_included_in_layout: bool,
    pub shrinks_past_padding: bool,
    pub layout_direction: &'static str,
}

/// The shared styles a layer follows, the kind of style it is, and where it was deleted from.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Styling {
    pub internal_only: bool,
    pub deleted_from: Vec<String>,
    pub fill_style_id: Option<String>,
    pub stroke_style_id: Option<String>,
    pub text_style_id: Option<String>,
    pub effect_style_id: Option<String>,
    pub grid_style_id: Option<String>,
    pub shared_style_type: Option<&'static str>,
}

fn stack_mode(name: Option<&str>) -> &'static str {
    match name {
        Some("HORIZONTAL") => "HORIZONTAL",
        Some("VERTICAL") => "VERTICAL",
        _ => "NONE",
    }
}

/// An axis a hugging frame resizes to fit (`mapStackSizing`).
fn sizing(name: Option<&str>) -> &'static str {
    match name {
        Some("RESIZE_TO_FIT" | "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE") => "HUG",
        _ => "FIXED",
    }
}

/// Open Canvas has no `SPACE_EVENLY` (`mapStackJustify`).
fn justify(name: Option<&str>) -> &'static str {
    match name {
        Some("CENTER") => "CENTER",
        Some("MAX") => "MAX",
        Some("SPACE_BETWEEN" | "SPACE_EVENLY") => "SPACE_BETWEEN",
        _ => "MIN",
    }
}

fn counter_align(name: Option<&str>) -> &'static str {
    match name {
        Some("CENTER") => "CENTER",
        Some("MAX") => "MAX",
        Some("STRETCH") => "STRETCH",
        Some("BASELINE") => "BASELINE",
        _ => "MIN",
    }
}

fn align_self(name: Option<&str>) -> &'static str {
    match name {
        Some("MIN") => "MIN",
        Some("CENTER") => "CENTER",
        Some("MAX") => "MAX",
        Some("STRETCH") => "STRETCH",
        Some("BASELINE") => "BASELINE",
        _ => "AUTO",
    }
}

/// A layer's auto layout.
#[must_use]
pub fn stack_layout(record: &NodeChange) -> StackLayout {
    let layout_mode = stack_mode(record.stack_mode().map(kiwi_name).as_deref());
    let is_stack = layout_mode != "NONE";
    let primary_sizing = record.stack_primary_sizing().map(kiwi_name);
    // A stack saved without its primary sizing hugs along it.
    let primary_axis_sizing = if primary_sizing.is_none() && is_stack {
        "HUG"
    } else {
        sizing(primary_sizing.as_deref())
    };
    let padding = finite(record.stack_padding()).unwrap_or(0.0);
    let side = |own: Option<f64>| finite(own).unwrap_or(padding);
    // `stackCounterSpacing` is the one field whose saved NaN means something: wrapped lines
    // spaced as the items are (`MEANINGFUL_NAN_FIELDS`).
    let counter_axis_spacing = match record.stack_counter_spacing() {
        Some(spacing) if spacing.is_nan() => None,
        spacing => Some(finite(spacing).unwrap_or(0.0)),
    };
    StackLayout {
        layout_mode,
        item_spacing: finite(record.stack_spacing()).unwrap_or(0.0),
        padding_top: side(record.stack_vertical_padding()),
        padding_bottom: side(record.stack_padding_bottom()),
        padding_left: side(record.stack_horizontal_padding()),
        padding_right: side(record.stack_padding_right()),
        primary_axis_sizing,
        counter_axis_sizing: sizing(record.stack_counter_sizing().map(kiwi_name).as_deref()),
        primary_axis_align: justify(
            record
                .stack_primary_align_items()
                .or(record.stack_justify())
                .map(kiwi_name)
                .as_deref(),
        ),
        counter_axis_align: counter_align(
            record
                .stack_counter_align_items()
                .map(kiwi_name)
                .or_else(|| record.stack_counter_align().map(kiwi_name))
                .as_deref(),
        ),
        layout_wrap: if record.stack_wrap().map(kiwi_name).as_deref() == Some("WRAP") {
            "WRAP"
        } else {
            "NO_WRAP"
        },
        counter_axis_spacing,
        layout_positioning: if record.stack_positioning().map(kiwi_name).as_deref()
            == Some("ABSOLUTE")
        {
            "ABSOLUTE"
        } else {
            "AUTO"
        },
        layout_grow: finite(record.stack_child_primary_grow()).unwrap_or(0.0),
        layout_align_self: align_self(record.stack_child_align_self().map(kiwi_name).as_deref()),
        counter_axis_align_content: if record
            .stack_counter_align_content()
            .map(kiwi_name)
            .as_deref()
            == Some("SPACE_BETWEEN")
        {
            "SPACE_BETWEEN"
        } else {
            "AUTO"
        },
        item_reverse_z_index: record.stack_reverse_z_index().unwrap_or(false),
        strokes_included_in_layout: record.borders_take_space().unwrap_or(false),
        shrinks_past_padding: is_stack
            && record.stack_layout_version().unwrap_or(0) < PADDING_HOLDS_SIZE_LAYOUT_VERSION,
        layout_direction: plugin_direction(record, "layoutDirection"),
    }
}

/// The layer a style reference names, unless it names none (`styleRefId`); Figma's unset GUID
/// is none.
pub(crate) fn style_ref(style: Option<&StyleId>) -> Option<String> {
    let guid = style?.guid.as_ref()?;
    (!is_unset_guid(guid)).then(|| id_of(guid))
}

fn shared_style_type(record: &NodeChange) -> Option<&'static str> {
    match record.style_type().map(kiwi_name).as_deref() {
        Some("FILL") => Some("FILL"),
        Some("TEXT") => Some("TEXT"),
        Some("EFFECT") => Some("EFFECT"),
        Some("GRID") => Some("GRID"),
        _ => None,
    }
}

/// A layer's shared styles.
#[must_use]
pub fn styling(record: &NodeChange) -> Styling {
    let shared_style_type = shared_style_type(record);
    Styling {
        internal_only: record.internal_only() == Some(true) || shared_style_type.is_some(),
        deleted_from: record
            .ancestor_path_before_deletion()
            .map_or_else(Vec::new, |path| path.iter().map(id_of).collect()),
        fill_style_id: style_ref(record.style_id_for_fill()),
        stroke_style_id: style_ref(record.style_id_for_stroke_fill()),
        text_style_id: style_ref(record.style_id_for_text()),
        effect_style_id: style_ref(record.style_id_for_effect()),
        grid_style_id: style_ref(record.style_id_for_grid()),
        shared_style_type,
    }
}
