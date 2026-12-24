//! Where a layer came from, as `extractOccurrenceMetadata` gives it
//! (`packages/fig/src/node-change/convert.ts`): the layer of a document's page is an occurrence,
//! which keeps no raw copy of its record, only the auto layout the record saved, beside the
//! defaults of a layer that came from nowhere (`createDefaultSourceMetadata`). The TypeScript
//! stays the reference, and `packages/fig/tests/crate/layers.test.ts` compares the two.

use open_pencil_fig::model::NodeChange;
use serde::Serialize;

use crate::records::{finite, kiwi_name};

/// The auto layout a record saved, as it saved it (`extractFigmaLayoutMetadata`): names as the
/// file writes them, numbers as they are unless they are not finite, and nothing for a field the
/// record leaves out.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedLayout {
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_spacing: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_padding: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_padding_right: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_padding_bottom: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_counter_align: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_justify: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_counter_align_items: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_counter_align_content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_primary_align_items: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_primary_sizing: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_counter_sizing: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_vertical_padding: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_horizontal_padding: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_wrap: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_positioning: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_child_primary_grow: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_child_align_self: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_counter_spacing: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    borders_take_space: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stack_reverse_z_index: Option<bool>,
}

/// What a layer keeps of the `.fig` record it came from (`FigmaSourcePayload`), which an
/// occurrence leaves empty beside its layout.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FigSource {
    raw_size: Option<()>,
    raw_transform: Option<()>,
    raw_node_fields: serde_json::Map<String, serde_json::Value>,
    layout: SavedLayout,
    symbol_overrides: Vec<()>,
    component_prop_assignments: Vec<()>,
    hidden_slot_assignments: Vec<()>,
    derived_symbol_data: Vec<()>,
    derived_symbol_data_layout_version: Option<()>,
    uniform_scale_factor: Option<()>,
}

/// A layer's source (`SourceMetadata`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    format: Option<()>,
    id: Option<()>,
    order_key: Option<()>,
    edited_fields: Vec<()>,
    fig: FigSource,
}

fn layout(record: &NodeChange) -> SavedLayout {
    SavedLayout {
        stack_mode: record.stack_mode().map(kiwi_name),
        stack_spacing: finite(record.stack_spacing()),
        stack_padding: finite(record.stack_padding()),
        stack_padding_right: finite(record.stack_padding_right()),
        stack_padding_bottom: finite(record.stack_padding_bottom()),
        stack_counter_align: record.stack_counter_align().map(kiwi_name),
        stack_justify: record.stack_justify().map(kiwi_name),
        stack_counter_align_items: record.stack_counter_align_items().map(kiwi_name),
        stack_counter_align_content: record.stack_counter_align_content().map(kiwi_name),
        stack_primary_align_items: record.stack_primary_align_items().map(kiwi_name),
        stack_primary_sizing: record.stack_primary_sizing().map(kiwi_name),
        stack_counter_sizing: record.stack_counter_sizing().map(kiwi_name),
        stack_vertical_padding: finite(record.stack_vertical_padding()),
        stack_horizontal_padding: finite(record.stack_horizontal_padding()),
        stack_wrap: record.stack_wrap().map(kiwi_name),
        stack_positioning: record.stack_positioning().map(kiwi_name),
        stack_child_primary_grow: finite(record.stack_child_primary_grow()),
        stack_child_align_self: record.stack_child_align_self().map(kiwi_name),
        // NaN is how Figma saves a counter spacing that follows the item spacing.
        stack_counter_spacing: record
            .stack_counter_spacing()
            .filter(|spacing| spacing.is_finite() || spacing.is_nan()),
        borders_take_space: record.borders_take_space(),
        stack_reverse_z_index: record.stack_reverse_z_index(),
    }
}

/// The source of the layer a record makes.
#[must_use]
pub fn source(record: &NodeChange) -> Source {
    Source {
        format: None,
        id: None,
        order_key: None,
        edited_fields: Vec::new(),
        fig: FigSource {
            raw_size: None,
            raw_transform: None,
            raw_node_fields: serde_json::Map::new(),
            layout: layout(record),
            symbol_overrides: Vec::new(),
            component_prop_assignments: Vec::new(),
            hidden_slot_assignments: Vec::new(),
            derived_symbol_data: Vec::new(),
            derived_symbol_data_layout_version: None,
            uniform_scale_factor: None,
        },
    }
}
