//! A layer's own settings as the scene graph holds them, converted from its `.fig` record as
//! `nodeChangeToProps` does (`packages/fig/src/node-change/convert.ts`): kind, position and size,
//! fills and effects, opacity, visibility, blending, corners, constraints, size limits, masks, and clipping. The
//! TypeScript converter stays the reference, and `packages/fig/tests/crate/layers.test.ts`
//! compares the two over every layer of a page.
//!
//! A saved number that is not finite is left out, so a layer takes the field's default, as the
//! TypeScript reader leaves it out before converting a record (`withFiniteNumbers`).

use std::collections::BTreeMap;

use open_pencil_fig::Document;
use open_pencil_fig::model::{NodeChange, NodeType, OptionalVector, Paint};
use serde::Serialize;

use crate::bindings::{binding_scales, bound_variables};
use crate::component::{ComponentSettings, component_settings};
use crate::glyphs::{Glyph, derived_glyphs};
use crate::grids::{Grids, grids};
use crate::layout::{StackLayout, Styling, stack_layout, styling};
use crate::metadata::{Metadata, metadata};
use crate::motion::{Timeline, timeline};
use crate::paint::{
    Fill, LayerEffect, Stroke, StrokeStyle, convert_effects, convert_fills, convert_strokes,
};
use crate::placement::{Placement, node_type, placement};
use crate::records::finite;
use crate::relative::{RelativeSizes, relative_sizes};
use crate::slide::{Slide, slide};
use crate::source::{Source, source};
use crate::text::{TextSettings, derived_text_size, text_settings};
use crate::textpath::{Rect, TextPathData, expand, text_path_data};
use crate::vector::{
    ArcData, GeometryPath, Network, align_winding_rules, arc_data, geometry_paths, stroke_join,
    vector_network,
};

/// The fewest and most points a polygon or star keeps (`POINT_COUNT_RANGE`).
const POINT_COUNT_RANGE: (u32, u32) = (3, 60);

/// A stroke weight a layer without one has (`DEFAULT_STROKE_WEIGHT`).
const DEFAULT_STROKE_WEIGHT: f64 = 1.0;

/// A miter limit a layer without one has (`DEFAULT_STROKE_MITER_LIMIT`).
const DEFAULT_STROKE_MITER_LIMIT: f64 = 4.0;

/// An aspect ratio a layer keeps as it is resized.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Ratio {
    pub x: f64,
    pub y: f64,
}

/// The box a layer was laid out at, as Figma saved it: a text's size, or the place and size of
/// a container that hugs its content and shows a paint.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct DerivedLayout {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
    pub width: f64,
    pub height: f64,
}

/// A container's saved box, where it hugs along an axis and shows a fill or stroke; it wins over
/// a text's (`visibleContainerDerivedLayout`).
fn container_layout(
    record: &NodeChange,
    layout: &StackLayout,
    placement: &Placement,
) -> Option<DerivedLayout> {
    let shows = |paints: Option<&Vec<Paint>>| {
        paints.is_some_and(|paints| paints.iter().any(|paint| paint.visible != Some(false)))
    };
    let hugs = layout.primary_axis_sizing == "HUG" || layout.counter_axis_sizing == "HUG";
    (layout.layout_mode != "NONE"
        && hugs
        && (shows(record.fill_paints()) || shows(record.stroke_paints())))
    .then_some(DerivedLayout {
        x: Some(placement.x),
        y: Some(placement.y),
        width: placement.width,
        height: placement.height,
    })
}

fn derived_layout(
    record: &NodeChange,
    layout: &StackLayout,
    placement: &Placement,
) -> Option<DerivedLayout> {
    container_layout(record, layout, placement).or_else(|| {
        derived_text_size(record).map(|(width, height)| DerivedLayout {
            x: None,
            y: None,
            width,
            height,
        })
    })
}

/// The settings of one layer, by the scene graph's names for them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerSettings {
    pub node_type: &'static str,
    /// The record's name, or its kind where it has none.
    pub name: String,
    #[serde(flatten)]
    pub placement: Placement,
    #[serde(flatten)]
    pub layout: StackLayout,
    #[serde(flatten)]
    pub styling: Styling,
    #[serde(flatten)]
    pub component: ComponentSettings,
    #[serde(flatten)]
    pub grids: Grids,
    #[serde(flatten)]
    pub metadata: Metadata,
    #[serde(flatten)]
    pub text: TextSettings,
    #[serde(flatten)]
    pub relative: RelativeSizes,
    pub timeline: Option<Timeline>,
    pub slide: Option<Slide>,
    pub source: Source,
    pub bound_variables: BTreeMap<String, String>,
    pub variable_assignment_scales: BTreeMap<String, f64>,
    pub variable_binding_scales: BTreeMap<String, f64>,
    pub derived_layout: Option<DerivedLayout>,
    pub derived_text_glyphs: Vec<Glyph>,
    pub fills: Vec<Fill>,
    pub strokes: Vec<Stroke>,
    pub vector_network: Option<Network>,
    pub fill_geometry: Vec<GeometryPath>,
    pub stroke_geometry: Vec<GeometryPath>,
    pub arc_data: Option<ArcData>,
    pub stroke_join: String,
    pub effects: Vec<LayerEffect>,
    pub opacity: f64,
    pub visible: bool,
    pub locked: bool,
    pub blend_mode: String,
    /// Only a boolean operation has one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boolean_operation: Option<&'static str>,
    pub stroke_weight: f64,
    pub stroke_align: &'static str,
    pub stroke_cap: String,
    pub dash_pattern: Vec<f64>,
    pub border_top_weight: f64,
    pub border_right_weight: f64,
    pub border_bottom_weight: f64,
    pub border_left_weight: f64,
    pub independent_stroke_weights: bool,
    pub stroke_miter_limit: f64,
    pub corner_radius: f64,
    pub top_left_radius: f64,
    pub top_right_radius: f64,
    pub bottom_right_radius: f64,
    pub bottom_left_radius: f64,
    pub independent_corners: bool,
    pub corner_smoothing: f64,
    /// Only a polygon or star saves its points.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub star_inner_radius: Option<f64>,
    pub horizontal_constraint: &'static str,
    pub vertical_constraint: &'static str,
    pub min_width: Option<f64>,
    pub max_width: Option<f64>,
    pub min_height: Option<f64>,
    pub max_height: Option<f64>,
    pub target_aspect_ratio: Option<Ratio>,
    pub is_mask: bool,
    pub mask_type: String,
    pub mask_is_outline: bool,
    pub expanded: bool,
    pub auto_rename: bool,
    pub clips_content: bool,
    /// Only lettering on a path has one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_path_data: Option<TextPathData>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_path_box: Option<Rect>,
}

/// The name a model enum is written with in a file, such as `PASS_THROUGH`.
fn name_of(value: &impl Serialize) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|name| name.as_str().map(str::to_owned))
        .unwrap_or_default()
}

/// A constraint as the scene graph names it; a fixed one reads as the side it fixes to
/// (`mapConstraint`).
fn constraint(name: Option<&str>) -> &'static str {
    match name {
        Some("CENTER") => "CENTER",
        Some("MAX") => "MAX",
        Some("STRETCH") => "STRETCH",
        Some("SCALE") => "SCALE",
        _ => "MIN",
    }
}

fn boolean_operation(record: &NodeChange) -> Option<&'static str> {
    if record.r#type() != Some(&NodeType::BooleanOperation) {
        return None;
    }
    Some(match record.boolean_operation().map(name_of).as_deref() {
        Some("SUBTRACT") => "SUBTRACT",
        Some("INTERSECT") => "INTERSECT",
        Some("EXCLUDE" | "XOR") => "EXCLUDE",
        _ => "UNION",
    })
}

/// A size limit's side: a positive number, or a zero or positive one for a maximum
/// (`minimumSizeDimension`, `maximumSizeDimension`).
fn limit(
    size: Option<&OptionalVector>,
    side: fn(&open_pencil_fig::model::Vector) -> f64,
) -> Option<f64> {
    let value = side(size?.value.as_ref()?);
    value.is_finite().then_some(value)
}

fn minimum(
    size: Option<&OptionalVector>,
    side: fn(&open_pencil_fig::model::Vector) -> f64,
) -> Option<f64> {
    limit(size, side).filter(|value| *value > 0.0)
}

fn maximum(
    size: Option<&OptionalVector>,
    side: fn(&open_pencil_fig::model::Vector) -> f64,
) -> Option<f64> {
    limit(size, side).filter(|value| *value >= 0.0)
}

fn ratio(record: &NodeChange) -> Option<Ratio> {
    let value = record.target_aspect_ratio()?.value.as_ref()?;
    (value.x.is_finite() && value.y.is_finite()).then_some(Ratio {
        x: value.x,
        y: value.y,
    })
}

/// The settings a record gives its layer.
#[must_use]
pub fn layer_settings(record: &NodeChange, document: &Document) -> LayerSettings {
    let corner = finite(record.corner_radius());
    let radius = |own: Option<f64>| finite(own).or(corner).unwrap_or(0.0);
    let stroke_align = match record.stroke_align().map(name_of).as_deref() {
        Some("INSIDE") => "INSIDE",
        Some("OUTSIDE") => "OUTSIDE",
        _ => "CENTER",
    };
    let mask_type = match record.mask_type().map(name_of).as_deref() {
        None => "ALPHA".to_owned(),
        // A `.fig` file stores a vector mask as an outline.
        Some("OUTLINE") => "VECTOR".to_owned(),
        Some(other) => other.to_owned(),
    };
    let node_type = node_type(record);
    let placement = placement(record);
    let layout = stack_layout(record);
    let derived_layout = derived_layout(record, &layout, &placement);
    let network = vector_network(record, document);
    // Per-vertex caps stay on the vector network, so only the layer's own counts.
    let stroke_cap = record
        .stroke_cap()
        .map_or_else(|| "NONE".to_owned(), name_of);
    let stroke_join = stroke_join(record, network.as_ref());
    let dash_pattern = record.dash_pattern().cloned().unwrap_or_default();
    let stroke_weight = finite(record.stroke_weight()).unwrap_or(DEFAULT_STROKE_WEIGHT);
    let mut settings = LayerSettings {
        strokes: convert_strokes(
            record.stroke_paints(),
            &StrokeStyle {
                weight: stroke_weight,
                align: stroke_align,
                cap: &stroke_cap,
                join: &stroke_join,
                dash_pattern: &dash_pattern,
            },
        ),
        fill_geometry: align_winding_rules(
            geometry_paths(record.fill_geometry(), document),
            network.as_ref(),
        ),
        stroke_geometry: geometry_paths(record.stroke_geometry(), document),
        arc_data: arc_data(record),
        vector_network: network,
        stroke_join,
        node_type,
        name: record
            .name()
            .map_or_else(|| node_type.to_owned(), Clone::clone),
        placement,
        layout,
        styling: styling(record),
        component: component_settings(record, node_type),
        grids: grids(record),
        metadata: metadata(record),
        text: text_settings(record),
        relative: relative_sizes(record),
        timeline: timeline(record),
        slide: slide(record),
        source: source(record),
        bound_variables: bound_variables(record),
        // Only a layer in a scaled instance has any, which a record's own conversion never does.
        variable_assignment_scales: BTreeMap::new(),
        variable_binding_scales: binding_scales(record),
        derived_layout,
        derived_text_glyphs: derived_glyphs(record, document),
        fills: convert_fills(record.fill_paints()),
        effects: convert_effects(record.effects()),
        opacity: finite(record.opacity()).unwrap_or(1.0),
        visible: record.visible().unwrap_or(true),
        locked: record.locked().unwrap_or(false),
        blend_mode: record
            .blend_mode()
            .map_or_else(|| "PASS_THROUGH".to_owned(), name_of),
        boolean_operation: boolean_operation(record),
        stroke_weight,
        stroke_align,
        stroke_cap,
        dash_pattern,
        border_top_weight: finite(record.border_top_weight()).unwrap_or(0.0),
        border_right_weight: finite(record.border_right_weight()).unwrap_or(0.0),
        border_bottom_weight: finite(record.border_bottom_weight()).unwrap_or(0.0),
        border_left_weight: finite(record.border_left_weight()).unwrap_or(0.0),
        independent_stroke_weights: record.border_stroke_weights_independent().unwrap_or(false),
        stroke_miter_limit: finite(record.miter_limit()).unwrap_or(DEFAULT_STROKE_MITER_LIMIT),
        corner_radius: corner.unwrap_or(0.0),
        top_left_radius: radius(record.rectangle_top_left_corner_radius()),
        top_right_radius: radius(record.rectangle_top_right_corner_radius()),
        bottom_right_radius: radius(record.rectangle_bottom_right_corner_radius()),
        bottom_left_radius: radius(record.rectangle_bottom_left_corner_radius()),
        independent_corners: record.rectangle_corner_radii_independent().unwrap_or(false),
        corner_smoothing: finite(record.corner_smoothing()).unwrap_or(0.0),
        point_count: record
            .count()
            .map(|count| count.clamp(POINT_COUNT_RANGE.0, POINT_COUNT_RANGE.1)),
        star_inner_radius: finite(record.star_inner_scale()).map(|scale| scale.clamp(0.0, 1.0)),
        horizontal_constraint: constraint(record.horizontal_constraint().map(name_of).as_deref()),
        vertical_constraint: constraint(record.vertical_constraint().map(name_of).as_deref()),
        min_width: minimum(record.min_size(), |size| size.x),
        max_width: maximum(record.max_size(), |size| size.x),
        min_height: minimum(record.min_size(), |size| size.y),
        max_height: maximum(record.max_size(), |size| size.y),
        target_aspect_ratio: ratio(record),
        is_mask: record.mask().unwrap_or(false),
        mask_type,
        mask_is_outline: record.mask_is_outline().unwrap_or(false),
        expanded: true,
        auto_rename: record.auto_rename().unwrap_or(true),
        // A group Figma saves as a frame that resizes to fit its content does not clip.
        clips_content: record.frame_mask_disabled() == Some(false)
            && record.resize_to_fit() != Some(true),
        text_path_data: None,
        text_path_box: None,
    };
    expand(&mut settings, text_path_data(record, document), record);
    settings
}
