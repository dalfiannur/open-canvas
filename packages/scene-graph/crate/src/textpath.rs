//! Lettering on a path: the path a `TEXT_PATH` record keeps, as `convertTextPathData` reads it,
//! and the layout box grown to hold the lettering that spills past it, as `expandPathTextLayoutBox`
//! does (`packages/fig/src/node-change/convert.ts`, `path/text-layout.ts`). The TypeScript stays
//! the reference, and `packages/fig/tests/crate/layers.test.ts` compares the two.

use open_pencil_fig::Document;
use open_pencil_fig::model::{NodeChange, NodeType};
use serde::Serialize;
use serde_json::Value;

use crate::convert::LayerSettings;
use crate::records::plugin_value;
use crate::vector::{GeometryPath, Network, Point, hex, read_network, unhex};

/// The style word Figma writes on the one segment a text path starts on.
const TEXT_PATH_START_SEGMENT: u32 = 0x01ff_ffff;

/// A rectangle in a layer's own coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// The path lettering follows (`TextPathData`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextPathData {
    network: Network,
    normalized_size: Point,
    t_value: f64,
    forward: bool,
    start_segment: usize,
}

/// A text path's path, read unscaled from the blob its vector data names; none for a record that
/// is not a text path or whose path cannot be read (`convertTextPathData`).
#[must_use]
pub fn text_path_data(record: &NodeChange, document: &Document) -> Option<TextPathData> {
    if record.r#type() != Some(&NodeType::TextPath) {
        return None;
    }
    let data = record.vector_data()?;
    let blob = data.vector_network_blob?;
    let size = data.normalized_size.as_ref()?;
    if size.x <= 0.0 || size.y <= 0.0 {
        return None;
    }
    let (network, segment_styles) = read_network(document.blob(blob)?, record)?;
    let start = record.text_path_start();
    Some(TextPathData {
        network,
        normalized_size: Point {
            x: size.x,
            y: size.y,
        },
        t_value: start.and_then(|start| start.t_value).unwrap_or(0.0),
        forward: start.and_then(|start| start.forward).unwrap_or(true),
        // Segment 0 when none is marked, as in Figma.
        start_segment: segment_styles
            .iter()
            .position(|word| word & TEXT_PATH_START_SEGMENT == TEXT_PATH_START_SEGMENT)
            .unwrap_or(0),
    })
}

/// The box an Open Canvas document saved for the path, which the layer's own box may have grown
/// from (`extractTextPathBox`).
fn saved_box(record: &NodeChange) -> Option<Rect> {
    let value: Value = serde_json::from_str(plugin_value(record, "textPathBox")?).ok()?;
    let object = value.as_object()?;
    let side = |key: &str| object.get(key)?.as_f64();
    let rect = Rect {
        x: side("x")?,
        y: side("y")?,
        width: side("width")?,
        height: side("height")?,
    };
    (f64::is_finite(rect.x + rect.y + rect.width + rect.height)
        && rect.width > 0.0
        && rect.height > 0.0)
        .then_some(rect)
}

/// How many coordinate pairs a path command takes; none for a code that is not one.
const fn pairs(command: u8) -> Option<usize> {
    match command {
        0 => Some(0),
        1 | 2 => Some(1),
        3 => Some(2),
        4 => Some(3),
        _ => None,
    }
}

/// Calls `visit` with the byte offset of each coordinate pair of a geometry blob. It stops at an
/// unknown command or one cut short (`readGeometryBlob`).
fn walk(blob: &[u8], mut visit: impl FnMut(usize)) {
    let mut at = 0;
    while let Some(&command) = blob.get(at) {
        let Some(count) = pairs(command) else {
            return;
        };
        if at + 1 + count * 8 > blob.len() {
            return;
        }
        at += 1;
        for _ in 0..count {
            visit(at);
            at += 8;
        }
    }
}

fn float_at(blob: &[u8], at: usize) -> f64 {
    let word = blob[at..at + 4].try_into().unwrap_or([0; 4]);
    f64::from(f32::from_le_bytes(word))
}

/// `Math.min` and `Math.max`, which a NaN spoils where the Rust ones skip it.
fn least(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.min(b)
    }
}

fn most(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.max(b)
    }
}

/// The box around every coordinate of the paths (`geometryBlobBounds`); none where they have
/// none.
fn bounds(paths: &[&GeometryPath]) -> Option<Rect> {
    let (mut min_x, mut min_y) = (f64::INFINITY, f64::INFINITY);
    let (mut max_x, mut max_y) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
    for path in paths {
        let blob = unhex(&path.commands_blob);
        walk(&blob, |at| {
            let (x, y) = (float_at(&blob, at), float_at(&blob, at + 4));
            min_x = least(min_x, x);
            min_y = least(min_y, y);
            max_x = most(max_x, x);
            max_y = most(max_y, y);
        });
    }
    (min_x != f64::INFINITY).then_some(Rect {
        x: min_x,
        y: min_y,
        width: max_x - min_x,
        height: max_y - min_y,
    })
}

/// The paths moved by (`dx`, `dy`), command bytes and all (`transformGeometryPaths` with no
/// turn or scale).
fn translated(paths: &mut [GeometryPath], dx: f64, dy: f64) {
    for path in paths {
        let mut blob = unhex(&path.commands_blob);
        let mut offsets = Vec::new();
        walk(&blob, |at| offsets.push(at));
        for at in offsets {
            let (x, y) = (float_at(&blob, at), float_at(&blob, at + 4));
            // The same sum the converter's matrix gives: 1x + 0y + dx and 0x + 1y + dy.
            #[expect(
                clippy::cast_possible_truncation,
                reason = "the blob stores 32-bit floats"
            )]
            let (x, y) = (
                (1.0 * x + 0.0 * y + dx) as f32,
                (0.0 * x + 1.0 * y + dy) as f32,
            );
            blob[at..at + 4].copy_from_slice(&x.to_le_bytes());
            blob[at + 4..at + 8].copy_from_slice(&y.to_le_bytes());
        }
        path.commands_blob = hex(&blob);
    }
}

/// How far the painted outlines and the glyphs' padding spill past the layer's box, on each side
/// (`measurePathTextOverflow`).
fn overflow(settings: &LayerSettings) -> [f64; 4] {
    let (width, height) = (settings.placement.width, settings.placement.height);
    let paths: Vec<&GeometryPath> = settings
        .fill_geometry
        .iter()
        .chain(&settings.stroke_geometry)
        .collect();
    let geometry = if paths.is_empty() {
        None
    } else {
        bounds(&paths)
    };
    let mut min_x = geometry.map_or(0.0, |rect| rect.x);
    let mut min_y = geometry.map_or(0.0, |rect| rect.y);
    let mut max_x = geometry.map_or(width, |rect| rect.x + rect.width);
    let mut max_y = geometry.map_or(height, |rect| rect.y + rect.height);
    // Baselines only, so each pads with its font size to cover the ascent and side bearings.
    for glyph in &settings.derived_text_glyphs {
        let pad = glyph
            .font_size
            .filter(|size| *size != 0.0 && !size.is_nan())
            .unwrap_or(0.0);
        min_x = least(min_x, glyph.x - pad * 0.25);
        min_y = least(min_y, glyph.y - pad);
        max_x = most(max_x, glyph.x + pad);
        max_y = most(max_y, glyph.y + pad * 0.35);
    }
    let pad = 1.0;
    let bump = |inside: bool| if inside { pad } else { 0.0 };
    [
        most(0.0, -min_x + bump(min_x < 0.0)),
        most(0.0, -min_y + bump(min_y < 0.0)),
        most(0.0, max_x - width + bump(max_x > width)),
        most(0.0, max_y - height + bump(max_y > height)),
    ]
}

/// Gives a text path's layer its path and grows its layout box to hold the lettering, moving the
/// layer's place and geometry so nothing shifts (`expandPathTextLayoutBox`). A saved box from
/// Open Canvas replaces the rebuilt size, from the place the growth moved it to.
pub fn expand(settings: &mut LayerSettings, data: Option<TextPathData>, record: &NodeChange) {
    let Some(data) = data else {
        return;
    };
    if settings.node_type != "TEXT" {
        return;
    }
    settings.text_path_data = Some(data);
    let (width, height) = (settings.placement.width, settings.placement.height);
    // The path maps onto the box Figma saved; anchor it before the box grows.
    let mut anchor = Rect {
        x: 0.0,
        y: 0.0,
        width,
        height,
    };
    let [left, top, right, bottom] = overflow(settings);
    if left != 0.0 || top != 0.0 || right != 0.0 || bottom != 0.0 {
        settings.placement.x -= left;
        settings.placement.y -= top;
        settings.placement.width = width + left + right;
        settings.placement.height = height + top + bottom;
        if left != 0.0 || top != 0.0 {
            anchor = Rect {
                x: left,
                y: top,
                width,
                height,
            };
            translated(&mut settings.stroke_geometry, left, top);
            translated(&mut settings.fill_geometry, left, top);
            for glyph in &mut settings.derived_text_glyphs {
                glyph.x += left;
                glyph.y += top;
            }
        }
    }
    settings.text_path_box = Some(saved_box(record).map_or(anchor, |saved| Rect {
        x: saved.x + anchor.x,
        y: saved.y + anchor.y,
        width: saved.width,
        height: saved.height,
    }));
}
