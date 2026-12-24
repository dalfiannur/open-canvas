//! A layer's layout grids and a page's guides, as `nodeChangeToProps` gives them
//! (`packages/fig/src/node-change/convert.ts`, `canvas-guides.ts`). The TypeScript stays the
//! reference, and `packages/fig/tests/crate/layers.test.ts` compares the two.

use open_pencil_fig::model::{Color, GUID, Guide, LayoutGrid, NodeChange};
use serde::Serialize;

use crate::records::kiwi_name;

/// A guide on a page, by the scene graph's names for it (`CanvasGuide`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasGuide {
    pub id: String,
    pub axis: &'static str,
    pub position: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fig_guid: Option<GUID>,
}

/// A layer's layout grids and guides.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Grids {
    pub layout_grids: Vec<LayoutGrid>,
    pub guides: Vec<CanvasGuide>,
}

/// A file's layout grids as Figma reads them: one without an alignment is dropped, and one
/// without a color is transparent (`convertLayoutGrids`).
fn layout_grids(record: &NodeChange) -> Vec<LayoutGrid> {
    record.layout_grids().map_or_else(Vec::new, |grids| {
        grids
            .iter()
            .filter(|grid| grid.r#type.is_some())
            .map(|grid| LayoutGrid {
                color: Some(grid.color.clone().unwrap_or(Color {
                    r: 0.0,
                    g: 0.0,
                    b: 0.0,
                    a: 0.0,
                })),
                ..grid.clone()
            })
            .collect()
    })
}

/// A guide, unless it has no finite offset or an axis other than X or Y; `index` is its place
/// among the saved guides, dropped ones included (`importCanvasGuides`).
fn guide(index: usize, saved: &Guide) -> Option<CanvasGuide> {
    let position = saved.offset.filter(|offset| offset.is_finite())?;
    let axis = match saved.axis.as_ref().map(kiwi_name).as_deref() {
        Some("X") => "x",
        Some("Y") => "y",
        _ => return None,
    };
    let id = saved.guid.as_ref().map_or_else(
        || format!("guide:{index}"),
        |guid| format!("fig-guide:{}:{}", guid.session_id, guid.local_id),
    );
    Some(CanvasGuide {
        id,
        axis,
        position,
        fig_guid: saved.guid.clone(),
    })
}

#[must_use]
pub fn grids(record: &NodeChange) -> Grids {
    Grids {
        layout_grids: layout_grids(record),
        guides: record.guides().map_or_else(Vec::new, |guides| {
            guides
                .iter()
                .enumerate()
                .filter_map(|(index, saved)| guide(index, saved))
                .collect()
        }),
    }
}
