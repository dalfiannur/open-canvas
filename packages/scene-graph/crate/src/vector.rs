//! A vector layer's network and geometry as the scene graph holds them, converted from its `.fig`
//! record and the blobs it names as `convertVectorAndStrokeProps` does
//! (`packages/fig/src/node-change/convert.ts`, `vector/network.ts`, `vector/geometry.ts`).
//!
//! A blob that cannot be read, such as one cut short, leaves the layer without a network, as the
//! TypeScript reader's `catch` does.

use std::collections::HashMap;
use std::fmt::Write;

use open_pencil_fig::Document;
use open_pencil_fig::model::{NodeChange, Path};
use serde::Serialize;

use crate::paint::{Fill, convert_fills};
use crate::records::{id_of, kiwi_name};

/// One point of a vector network.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vertex {
    pub x: f64,
    pub y: f64,
    handle_mirroring: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    stroke_cap: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke_join: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    corner_radius: Option<f64>,
}

/// A point of a tangent handle.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// The sweep of an arc or ring.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArcData {
    starting_angle: f64,
    ending_angle: f64,
    inner_radius: f64,
}

/// A layer's arc, a full turn where the record leaves out its end (`mapArcData`).
#[must_use]
pub fn arc_data(record: &NodeChange) -> Option<ArcData> {
    let data = record.arc_data()?;
    Some(ArcData {
        starting_angle: data.starting_angle.unwrap_or(0.0),
        ending_angle: data.ending_angle.unwrap_or(std::f64::consts::TAU),
        inner_radius: data.inner_radius.unwrap_or(0.0),
    })
}

/// A curve between two vertices.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    start: u32,
    end: u32,
    tangent_start: Point,
    tangent_end: Point,
}

/// A filled area bounded by loops of segments.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Region {
    winding_rule: &'static str,
    loops: Vec<Vec<u32>>,
    /// The region's own paints; without them it draws the layer's fills.
    #[serde(skip_serializing_if = "Option::is_none")]
    fills: Option<Vec<Fill>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    fill_style_id: Option<String>,
}

/// The shape a vector layer draws.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Network {
    pub vertices: Vec<Vertex>,
    segments: Vec<Segment>,
    regions: Vec<Region>,
}

/// A bounds-checked little-endian cursor over a blob.
struct Cursor<'a> {
    data: &'a [u8],
    at: usize,
}

impl Cursor<'_> {
    fn word(&mut self) -> Option<[u8; 4]> {
        let bytes = self.data.get(self.at..self.at.checked_add(4)?)?;
        self.at += 4;
        bytes.try_into().ok()
    }

    fn u32(&mut self) -> Option<u32> {
        self.word().map(u32::from_le_bytes)
    }

    fn f32(&mut self) -> Option<f64> {
        self.word().map(|word| f64::from(f32::from_le_bytes(word)))
    }
}

/// The names the style table gives, by style id; a later entry replaces an earlier one.
fn styles(record: &NodeChange) -> HashMap<u32, &NodeChange> {
    record
        .vector_data()
        .and_then(|data| data.style_override_table.as_ref())
        .map(|table| {
            table
                .iter()
                .filter_map(|entry| Some((entry.style_id()?, entry)))
                .collect()
        })
        .unwrap_or_default()
}

/// A region's own paints, and the shared style they come from, from its style entry.
fn region_fills(style: Option<&&NodeChange>) -> (Option<Vec<Fill>>, Option<String>) {
    let Some(paints) = style.and_then(|style| style.fill_paints()) else {
        return (None, None);
    };
    let style_id = style
        .and_then(|style| style.style_id_for_fill())
        .and_then(|reference| reference.guid.as_ref())
        // The unset GUID clears a reference.
        .filter(|guid| (guid.session_id, guid.local_id) != (u32::MAX, u32::MAX))
        .map(id_of);
    (Some(convert_fills(Some(paints))), style_id)
}

/// The network a blob holds, with the vertices' styles from the record's style table, and each
/// segment's style word, which the network itself drops (`readVectorNetworkBlob`).
pub(crate) fn read_network(data: &[u8], record: &NodeChange) -> Option<(Network, Vec<u32>)> {
    let styles = styles(record);
    let mut cursor = Cursor { data, at: 0 };
    let vertex_count = cursor.u32()?;
    let segment_count = cursor.u32()?;
    let region_count = cursor.u32()?;
    let mut vertices = Vec::new();
    for _ in 0..vertex_count {
        let style = styles.get(&cursor.u32()?);
        let (x, y) = (cursor.f32()?, cursor.f32()?);
        let text = |name: Option<String>| name.filter(|name| !name.is_empty());
        vertices.push(Vertex {
            x,
            y,
            handle_mirroring: style
                .and_then(|style| style.handle_mirroring())
                .map_or_else(|| "NONE".to_owned(), kiwi_name),
            stroke_cap: text(style.and_then(|style| style.stroke_cap()).map(kiwi_name)),
            stroke_join: text(style.and_then(|style| style.stroke_join()).map(kiwi_name)),
            corner_radius: style.and_then(|style| style.corner_radius()),
        });
    }
    let mut segments = Vec::new();
    let mut segment_styles = Vec::new();
    for _ in 0..segment_count {
        segment_styles.push(cursor.u32()?);
        let start = cursor.u32()?;
        let tangent_start = Point {
            x: cursor.f32()?,
            y: cursor.f32()?,
        };
        let end = cursor.u32()?;
        let tangent_end = Point {
            x: cursor.f32()?,
            y: cursor.f32()?,
        };
        segments.push(Segment {
            start,
            end,
            tangent_start,
            tangent_end,
        });
    }
    let mut regions = Vec::new();
    for _ in 0..region_count {
        // The low bit is the winding rule; the rest is the region's style id, which names its
        // fill.
        let word = cursor.u32()?;
        let style = styles.get(&(word >> 1));
        let mut loops = Vec::new();
        for _ in 0..cursor.u32()? {
            let mut segment_ids = Vec::new();
            for _ in 0..cursor.u32()? {
                segment_ids.push(cursor.u32()?);
            }
            loops.push(segment_ids);
        }
        let (fills, fill_style_id) = region_fills(style);
        regions.push(Region {
            winding_rule: if word & 1 == 1 { "NONZERO" } else { "EVENODD" },
            loops,
            fills,
            fill_style_id,
        });
    }
    Some((
        Network {
            vertices,
            segments,
            regions,
        },
        segment_styles,
    ))
}

/// The record's vector network, scaled from the size it was saved at to the layer's own
/// (`resolveVectorNetwork`); none for a layer without one or with one that cannot be read.
#[must_use]
pub fn vector_network(record: &NodeChange, document: &Document) -> Option<Network> {
    let data = record.vector_data()?;
    let blob = document.blob(data.vector_network_blob?)?;
    let (mut network, _) = read_network(blob, record)?;
    let node = record.size();
    let (width, height) = node.map_or((0.0, 0.0), |size| (size.x, size.y));
    // Each axis scales on its own: a straight line has no extent across it to scale.
    let scale = |saved: Option<f64>, node: f64| match saved {
        Some(saved) if saved > 0.0 && node > 0.0 => node / saved,
        _ => 1.0,
    };
    let sx = scale(data.normalized_size.as_ref().map(|size| size.x), width);
    let sy = scale(data.normalized_size.as_ref().map(|size| size.y), height);
    if sx != 1.0 || sy != 1.0 {
        for vertex in &mut network.vertices {
            vertex.x *= sx;
            vertex.y *= sy;
        }
        for segment in &mut network.segments {
            segment.tangent_start = Point {
                x: segment.tangent_start.x * sx,
                y: segment.tangent_start.y * sy,
            };
            segment.tangent_end = Point {
                x: segment.tangent_end.x * sx,
                y: segment.tangent_end.y * sy,
            };
        }
    }
    Some(network)
}

/// The join a layer strokes with: its own, else the first its vertices set, else a miter
/// (`getVectorStrokeJoin`).
#[must_use]
pub fn stroke_join(record: &NodeChange, network: Option<&Network>) -> String {
    record
        .stroke_join()
        .map(kiwi_name)
        .or_else(|| {
            network?
                .vertices
                .iter()
                .find_map(|vertex| vertex.stroke_join.clone())
        })
        .unwrap_or_else(|| "MITER".to_owned())
}

/// An outline's drawing commands, by the blob they were saved as.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeometryPath {
    winding_rule: &'static str,
    /// The blob's bytes as lowercase hex.
    pub(crate) commands_blob: String,
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut text, byte| {
        let _ = write!(text, "{byte:02x}");
        text
    })
}

/// The bytes lowercase hex `text` writes, as `hex` gave it.
pub(crate) fn unhex(text: &str) -> Vec<u8> {
    text.as_bytes()
        .as_chunks::<2>()
        .0
        .iter()
        .filter_map(|pair| u8::from_str_radix(std::str::from_utf8(pair).ok()?, 16).ok())
        .collect()
}

/// A path's outlines, leaving out one whose blob is missing or empty (`resolveGeometryPaths`).
/// The archive names the even-odd rule ODD.
#[must_use]
pub fn geometry_paths(paths: Option<&Vec<Path>>, document: &Document) -> Vec<GeometryPath> {
    paths.map_or_else(Vec::new, |paths| {
        paths
            .iter()
            .filter_map(|path| {
                let blob = document.blob(path.commands_blob?)?;
                if blob.is_empty() {
                    return None;
                }
                let rule = path.winding_rule.as_ref().map(kiwi_name);
                Some(GeometryPath {
                    winding_rule: if matches!(rule.as_deref(), Some("ODD" | "EVENODD")) {
                        "EVENODD"
                    } else {
                        "NONZERO"
                    },
                    commands_blob: hex(blob),
                })
            })
            .collect()
    })
}

/// Gives the outlines the winding rules of the network's regions where the two line up
/// (`alignGeometryWindingRules`).
#[must_use]
pub fn align_winding_rules(
    mut geometry: Vec<GeometryPath>,
    network: Option<&Network>,
) -> Vec<GeometryPath> {
    let regions = network.map_or(&[][..], |network| network.regions.as_slice());
    if geometry.len() == regions.len() {
        for (path, region) in geometry.iter_mut().zip(regions) {
            path.winding_rule = region.winding_rule;
        }
    } else if geometry.len() == 1
        && !regions.is_empty()
        && regions
            .iter()
            .all(|region| region.winding_rule == regions[0].winding_rule)
    {
        geometry[0].winding_rule = regions[0].winding_rule;
    }
    geometry
}
