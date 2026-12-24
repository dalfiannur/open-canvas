//! The draw.io document model, as `packages/drawio/src/model.ts` types it: the JSON the host
//! reads from a read and hands to a write.

use serde::{Deserialize, Serialize};

use crate::pairs::Pairs;

/// A point or offset, in the coordinates of the cell's parent.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// A cell's `mxGeometry`. A vertex has a box in its parent's coordinates. An edge has its bend
/// `points` and, when an end is not attached, `source_point` and `target_point`. A `relative`
/// vertex whose parent is an edge sits `x` of the way along the edge, from -1 at its source to 1
/// at its target, `y` across it, and `offset` from there.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Geometry {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub relative: bool,
    pub points: Vec<Point>,
    pub source_point: Option<Point>,
    pub target_point: Option<Point>,
    pub offset: Option<Point>,
}

impl Geometry {
    pub(crate) const NONE: Self = Self {
        x: 0.0,
        y: 0.0,
        width: 0.0,
        height: 0.0,
        relative: false,
        points: Vec::new(),
        source_point: None,
        target_point: None,
        offset: None,
    };
}

/// A `style` string: the names of stylesheet styles it starts from, such as `ellipse`, and its
/// `key=value` pairs, both in the order written.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Style {
    pub names: Vec<String>,
    pub values: Pairs,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Vertex,
    Edge,
}

impl Kind {
    /// The attribute draw.io marks a cell of this kind with.
    pub(crate) const fn attribute(self) -> &'static str {
        match self {
            Self::Vertex => "vertex",
            Self::Edge => "edge",
        }
    }
}

/// A shape or a connecting edge, in the order draw.io draws them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Cell {
    pub id: String,
    /// The cell or layer it belongs to.
    pub parent: String,
    pub kind: Kind,
    /// The label: HTML when the style says `html=1`, plain text otherwise.
    pub value: String,
    pub style: Style,
    pub geometry: Geometry,
    pub visible: bool,
    pub source: Option<String>,
    pub target: Option<String>,
    /// Attributes of the `UserObject` or `object` that wraps the cell, such as `tooltip` and
    /// `link`, and placeholders it fills in.
    pub attributes: Pairs,
}

/// One of a page's layers, bottom first: the cells whose parent it is draw on it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Layer {
    pub id: String,
    pub name: String,
    pub visible: bool,
    pub locked: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub id: String,
    pub name: String,
    /// The model's own attributes, such as `grid` and `background`.
    pub attributes: Pairs,
    /// The id of the cell at the root of the model, which the layers belong to.
    pub root_id: String,
    pub layers: Vec<Layer>,
    pub cells: Vec<Cell>,
}

/// A draw.io file: its pages, and the names of those that could not be read.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct File {
    pub pages: Vec<Page>,
    pub unreadable: Vec<String>,
}
