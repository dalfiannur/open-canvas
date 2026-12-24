//! What kind of layer a record makes and where it sits in its parent, as `resolveNodeType` and
//! `convertFigmaTransformProps` give them (`packages/fig/src/node-change/convert.ts`), with the
//! placement math of `packages/scene-graph/src/coordinate.ts` (`localTransformFromWorld`,
//! `getNodeLocalMatrix`). Each operation multiplies in the order the TypeScript does, so the
//! numbers come out the same.

use open_pencil_fig::model::{ComponentPropType, NodeChange};
use serde::Serialize;

use crate::records::kiwi_name;

/// The plugin id Open Canvas keeps its own state under (`OPEN_PENCIL_PLUGIN_ID`).
const PLUGIN_ID: &str = "open-pencil";

/// The plugin-data key a layer's kind is repeated under for files with no slot for it.
const NODE_TYPE_KEY: &str = "nodeType";

/// A side a layer without a size has (`UNSIZED_LAYER_SIDE`).
const UNSIZED_LAYER_SIDE: f64 = 100.0;

/// The steepest lean a layer can have, in degrees (`MAX_SKEW`).
const MAX_SKEW: f64 = 89.0;

/// A skew smaller than this, in degrees, is the noise of a file's 32-bit transform.
const SKEW_TOLERANCE_DEGREES: f64 = 1e-3;

type Mat3 = [f64; 9];

/// Where a layer sits in its parent and how large it is.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Placement {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub rotation: f64,
    pub skew: f64,
    pub flip_x: bool,
    pub flip_y: bool,
}

/// The scene graph's kind for a record's own type (`mapNodeType`); a type it does not know is a
/// rectangle.
fn mapped_type(record: &NodeChange) -> &'static str {
    match record.r#type().map(kiwi_name).as_deref() {
        Some("DOCUMENT") => "DOCUMENT",
        Some("VARIABLE") => "VARIABLE",
        Some("CANVAS") => "CANVAS",
        Some("FRAME") => "FRAME",
        Some("ROUNDED_RECTANGLE") => "ROUNDED_RECTANGLE",
        Some("ELLIPSE") => "ELLIPSE",
        // A text path stays text, with a format-neutral path kept for drawing it.
        Some("TEXT" | "TEXT_PATH") => "TEXT",
        Some("LINE") => "LINE",
        Some("STAR") => "STAR",
        Some("REGULAR_POLYGON") => "POLYGON",
        Some("VECTOR") => "VECTOR",
        Some("BOOLEAN_OPERATION") => "BOOLEAN_OPERATION",
        Some("GROUP") => "GROUP",
        Some("SECTION") => "SECTION",
        Some("COMPONENT" | "SYMBOL") => "COMPONENT",
        Some("COMPONENT_SET") => "COMPONENT_SET",
        Some("INSTANCE") => "INSTANCE",
        Some("CONNECTOR") => "CONNECTOR",
        Some("SHAPE_WITH_TEXT") => "SHAPE_WITH_TEXT",
        Some("STICKY") => "STICKY",
        Some("SLIDE") => "SLIDE",
        Some("SLIDE_ROW") => "SLIDE_ROW",
        Some("SLIDE_GRID") => "SLIDE_GRID",
        Some("CODE_COMPONENT") => "CODE_COMPONENT",
        _ => "RECTANGLE",
    }
}

/// The value Open Canvas kept under `key` in the record's plugin data. Only the first entry for
/// the key counts, as `readNodeChangePluginData` finds it.
fn plugin_value<'a>(record: &'a NodeChange, key: &str) -> Option<&'a str> {
    record
        .plugin_data()?
        .iter()
        .find(|entry| {
            entry.plugin_id.as_deref() == Some(PLUGIN_ID) && entry.key.as_deref() == Some(key)
        })?
        .value
        .as_deref()
}

/// Whether a record is a component set: of that type, with a variant property, or marked as one
/// (`isComponentSetRecord`).
fn is_component_set(record: &NodeChange) -> bool {
    mapped_type(record) == "COMPONENT_SET"
        || record.component_prop_defs().is_some_and(|defs| {
            defs.iter()
                .any(|def| def.r#type.as_ref() == Some(&ComponentPropType::Variant))
        })
        || plugin_value(record, NODE_TYPE_KEY) == Some("COMPONENT_SET")
}

/// Figma saves a plain group as a frame that resizes to fit; a hugging auto-layout frame has a
/// stack mode (`isFrameStoredGroup`).
fn is_frame_stored_group(record: &NodeChange) -> bool {
    mapped_type(record) == "FRAME"
        && record.resize_to_fit() == Some(true)
        && record
            .stack_mode()
            .is_none_or(|mode| kiwi_name(mode) == "NONE")
}

/// The kind of layer a record makes (`resolveNodeType`).
#[must_use]
pub fn node_type(record: &NodeChange) -> &'static str {
    let mapped = mapped_type(record);
    let marked = plugin_value(record, NODE_TYPE_KEY);
    if (mapped == "FRAME" && is_component_set(record)) || marked == Some("COMPONENT_SET") {
        return "COMPONENT_SET";
    }
    // A spec is written as a frame marked as one, its blocks as the frame's children.
    if mapped == "FRAME" && marked == Some("SPEC") {
        return "SPEC";
    }
    if is_frame_stored_group(record) {
        return "GROUP";
    }
    mapped
}

fn size_axis(value: Option<f64>) -> f64 {
    match value {
        None => UNSIZED_LAYER_SIDE,
        Some(value) if value.is_finite() => value,
        Some(_) => 0.0,
    }
}

fn finite_or_zero(value: f64) -> f64 {
    if value.is_finite() { value } else { 0.0 }
}

fn multiply(left: &Mat3, right: &Mat3) -> Mat3 {
    let row = |at: usize| {
        [
            left[at] * right[0] + left[at + 1] * right[3] + left[at + 2] * right[6],
            left[at] * right[1] + left[at + 1] * right[4] + left[at + 2] * right[7],
            left[at] * right[2] + left[at + 1] * right[5] + left[at + 2] * right[8],
        ]
    };
    let [a, b, c] = row(0);
    let [d, e, f] = row(3);
    let [g, h, i] = row(6);
    [a, b, c, d, e, f, g, h, i]
}

fn translated(dx: f64, dy: f64) -> Mat3 {
    [1.0, 0.0, dx, 0.0, 1.0, dy, 0.0, 0.0, 1.0]
}

fn scaled(sx: f64, sy: f64, px: f64, py: f64) -> Mat3 {
    [sx, 0.0, px - sx * px, 0.0, sy, py - sy * py, 0.0, 0.0, 1.0]
}

fn rotated(radians: f64, px: f64, py: f64) -> Mat3 {
    let (s, c) = radians.sin_cos();
    [
        c,
        -s,
        s * py + (1.0 - c) * px,
        s,
        c,
        -s * px + (1.0 - c) * py,
        0.0,
        0.0,
        1.0,
    ]
}

/// Leans the y axis by `degrees` about `(px, py)`, keeping both axes' length (`skewMatrix`).
fn skewed(degrees: f64, py: f64) -> Mat3 {
    let angle = degrees * std::f64::consts::PI / 180.0;
    let (sin, cos) = angle.sin_cos();
    [
        1.0,
        sin,
        -sin * py,
        0.0,
        cos,
        (1.0 - cos) * py,
        0.0,
        0.0,
        1.0,
    ]
}

/// How a layer sits in its parent, without its position (`getNodeLocalMatrix` at the origin).
fn local_matrix(kind: &str, size: (f64, f64), turn: &Turn) -> Mat3 {
    let (width, height) = size;
    let mut matrix = translated(0.0, 0.0);
    if turn.flip_x || turn.flip_y {
        let scale = scaled(
            if turn.flip_x { -1.0 } else { 1.0 },
            if turn.flip_y { -1.0 } else { 1.0 },
            width / 2.0,
            height / 2.0,
        );
        matrix = multiply(&matrix, &scale);
    }
    // A line turns about its start; any other layer about its center.
    let pivot = if kind == "LINE" {
        (0.0, 0.0)
    } else {
        (width / 2.0, height / 2.0)
    };
    if turn.rotation != 0.0 {
        let rotation = rotated(
            turn.rotation * std::f64::consts::PI / 180.0,
            pivot.0,
            pivot.1,
        );
        matrix = multiply(&matrix, &rotation);
    }
    if turn.skew != 0.0 {
        matrix = multiply(&matrix, &skewed(turn.skew, pivot.1));
    }
    matrix
}

struct Turn {
    rotation: f64,
    skew: f64,
    flip_x: bool,
    flip_y: bool,
}

/// The skew left in a turned and mirrored y axis once its mirror and its turn are taken off
/// (`skewOfAxis`).
fn skew_of_axis(y: (f64, f64), turn: f64) -> f64 {
    let (sin, cos) = turn.sin_cos();
    let skew = (cos * y.0 + sin * y.1).atan2(cos * y.1 - sin * y.0) * 180.0 / std::f64::consts::PI;
    if skew.abs() < SKEW_TOLERANCE_DEGREES {
        return 0.0;
    }
    // A layer cannot be drawn edge on, so a steeper lean stops at the limit.
    skew.clamp(-MAX_SKEW, MAX_SKEW)
}

/// The place and size a record gives its layer.
#[must_use]
pub fn placement(record: &NodeChange) -> Placement {
    let width = size_axis(record.size().map(|size| size.x));
    let height = size_axis(record.size().map(|size| size.y));
    let transform = record.transform();
    let mut x = transform.map_or(0.0, |matrix| finite_or_zero(matrix.m02));
    let mut y = transform.map_or(0.0, |matrix| finite_or_zero(matrix.m12));
    let (mut rotation, mut skew, mut flip_x) = (0.0, 0.0, false);
    let kind = mapped_type(record);
    // Documents and variables are not placed; every layer type is.
    if let Some(matrix) = transform
        && [matrix.m00, matrix.m01, matrix.m10, matrix.m11]
            .iter()
            .all(|value| value.is_finite())
        && kind != "DOCUMENT"
        && kind != "VARIABLE"
    {
        let (a, b, c, d) = (matrix.m00, matrix.m01, matrix.m10, matrix.m11);
        // A `.fig` transform says only whether a layer is mirrored, which reads as a horizontal
        // flip.
        flip_x = a * d - b * c < 0.0;
        // Under an identity parent the world matrix is the local one. The mirror it has is the
        // x axis's, so the y axis is never mirrored.
        let sx = if flip_x { -1.0 } else { 1.0 };
        let turn = c.atan2(sx * a);
        skew = skew_of_axis((sx * b, d), turn);
        rotation = turn * 180.0 / std::f64::consts::PI;
        if rotation.abs() < 1e-9 {
            rotation = 0.0;
        }
        let origin = local_matrix(
            kind,
            (width, height),
            &Turn {
                rotation,
                skew,
                flip_x,
                flip_y: false,
            },
        );
        x -= origin[2];
        y -= origin[5];
    }
    Placement {
        x,
        y,
        width,
        height,
        rotation,
        skew,
        flip_x,
        flip_y: false,
    }
}
