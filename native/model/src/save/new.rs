//! The record of a layer made from nothing, with what Figma gives a new one.

use open_pencil_fig::{index::RecordId, kiwi::Malformed};

use super::{
    SaveError,
    fields::{Fields, boolean, floats, string, varuint},
    order,
    removed::with_blobs,
    values::{guid_bytes, narrow},
};
use crate::{
    create::NewLayer,
    document::{Affine, Document, Outline, encode_commands},
    flatten::Geometry,
    regular::STAR_INNER,
};

const FONT: [&str; 2] = ["Inter", "Regular"];
const FONT_SIZE: f32 = 12.0;

/// What a new record says of its layer.
pub(crate) struct NewRecord<'a> {
    pub(crate) kind: NewLayer,
    pub(crate) name: &'a str,
    /// Where its parent has it, and its size.
    pub(crate) origin: [f64; 2],
    pub(crate) size: [f64; 2],
    /// Its turn about its origin, clockwise in radians.
    pub(crate) turn: f64,
    /// A text that takes the size of its characters.
    pub(crate) auto_size: bool,
    /// The row and column of a grid it stands in.
    pub(crate) cell: Option<[u64; 2]>,
    /// Where it is put by hand in a parent that lays its children out.
    pub(crate) absolute: bool,
    /// The outline of a vector, which says where it is in place of the origin and turn.
    pub(crate) geometry: Option<&'a Geometry>,
}

impl Document {
    /// Adds the record of a new layer on top of what `parent` holds, and returns its GUID.
    pub(crate) fn add_layer_record(
        &mut self,
        parent: RecordId,
        new: &NewRecord<'_>,
    ) -> Result<u64, SaveError> {
        // A vector's record names its outlines by where the message keeps them.
        let mut blob = u32::try_from(self.fig.index.blobs.len()).map_err(|_| Malformed)?;
        if let Some(geometry) = new.geometry {
            let outlines = geometry.fill.iter().chain(&geometry.stroke);
            let blobs: Vec<Vec<u8>> = std::iter::once(geometry.network.clone())
                .chain(outlines.map(|outline| encode_commands(&outline.commands)))
                .collect();
            let message = with_blobs(&self.fig, &blobs)?;
            self.restore_message(message)?;
            self.grown = true;
        }
        let (session, local) = self.minting();
        let local = local + 1;
        let guid = u64::from(session) << 32 | u64::from(local);
        let index = &self.fig.index;
        let top = index.children(parent).last().map_or(&[][..], |&top| {
            &self.fig.message[index.records[top].position.range()]
        });
        let mut place = guid_bytes(index.records[parent].guid);
        place.extend(string(&String::from_utf8_lossy(&order::between(top, None))));

        let mut fields = Fields::empty(&self.fig.schema, index.ids.node_change);
        fields.set("guid", guid_bytes(guid))?;
        fields.set("phase", choice(&fields, "phase", "CREATED")?)?;
        fields.set("parentIndex", place)?;
        let ty = match new.kind {
            NewLayer::Frame | NewLayer::Group => "FRAME",
            NewLayer::Rectangle => "ROUNDED_RECTANGLE",
            NewLayer::Ellipse => "ELLIPSE",
            NewLayer::Text => "TEXT",
            NewLayer::Line => "LINE",
            NewLayer::Polygon => "REGULAR_POLYGON",
            NewLayer::Star => "STAR",
            NewLayer::Boolean { .. } => "BOOLEAN_OPERATION",
            NewLayer::Vector { .. } => "VECTOR",
        };
        fields.set("type", choice(&fields, "type", ty)?)?;
        fields.set("name", string(new.name))?;
        fields.set("visible", boolean(true))?;
        fields.set("opacity", floats(&[1.0]))?;
        fields.set("size", floats(&new.size.map(narrow)))?;
        let [x, y] = new.origin.map(narrow);
        let (sin, cos) = new.turn.sin_cos();
        let [cos, sin] = [narrow(cos), narrow(sin)];
        let transform = match new.geometry {
            Some(Geometry { transform, .. }) => {
                let Affine { a, b, c, d, tx, ty } = *transform;
                [a, c, tx, b, d, ty].map(narrow)
            }
            None => [cos, -sin, x, sin, cos, y],
        };
        fields.set("transform", floats(&transform))?;
        fields.set("strokeWeight", floats(&[1.0]))?;
        // The window draws the stroke of an outline it makes itself on the outline.
        let align = match new.kind {
            NewLayer::Line | NewLayer::Polygon | NewLayer::Star => "CENTER",
            _ => "INSIDE",
        };
        fields.set("strokeAlign", choice(&fields, "strokeAlign", align)?)?;
        fields.set("strokeJoin", choice(&fields, "strokeJoin", "MITER")?)?;
        // A group paints nothing of its own.
        let shade = match new.kind {
            NewLayer::Frame => Some(1.0),
            NewLayer::Rectangle | NewLayer::Ellipse | NewLayer::Polygon | NewLayer::Star => {
                Some(217.0 / 255.0)
            }
            NewLayer::Text => Some(0.0),
            // A line is its stroke.
            NewLayer::Group
            | NewLayer::Line
            | NewLayer::Boolean { .. }
            | NewLayer::Vector { .. } => None,
        };
        if let Some(shade) = shade {
            let mut paint = fields.blank("fillPaints")?;
            paint.set("type", choice(&paint, "type", "SOLID")?)?;
            paint.set("color", floats(&[shade, shade, shade, 1.0]))?;
            paint.set("opacity", floats(&[1.0]))?;
            paint.set("visible", boolean(true))?;
            paint.set("blendMode", choice(&paint, "blendMode", "NORMAL")?)?;
            fields.set_list("fillPaints", &[paint])?;
        }
        if new.kind == NewLayer::Line {
            let mut paint = fields.blank("strokePaints")?;
            paint.set("type", choice(&paint, "type", "SOLID")?)?;
            paint.set("color", floats(&[0.0, 0.0, 0.0, 1.0]))?;
            paint.set("opacity", floats(&[1.0]))?;
            paint.set("visible", boolean(true))?;
            paint.set("blendMode", choice(&paint, "blendMode", "NORMAL")?)?;
            fields.set_list("strokePaints", &[paint])?;
        }
        if let Some([row, column]) = new.cell {
            fields.set("gridRowAnchor", guid_bytes(row))?;
            fields.set("gridColumnAnchor", guid_bytes(column))?;
        }
        if new.absolute {
            let positioning = choice(&fields, "stackPositioning", "ABSOLUTE")?;
            fields.set("stackPositioning", positioning)?;
        }
        if let Some(geometry) = new.geometry {
            outline(&mut fields, geometry, &mut blob)?;
        }
        match new.kind {
            // A frame clips what it holds.
            NewLayer::Frame => fields.set("frameMaskDisabled", boolean(false))?,
            // As Figma writes a group, which does not clip.
            NewLayer::Group => {
                fields.set("frameMaskDisabled", boolean(false))?;
                fields.set("resizeToFit", boolean(true))?;
            }
            NewLayer::Text => text(&mut fields, new)?,
            NewLayer::Polygon => fields.set("count", count(3))?,
            NewLayer::Star => {
                fields.set("count", count(5))?;
                fields.set("starInnerScale", floats(&[STAR_INNER]))?;
            }
            NewLayer::Rectangle | NewLayer::Ellipse | NewLayer::Line => {}
            NewLayer::Vector { paints, look } => {
                // How the one looks and the other is painted, over what a new layer is given.
                self.copy_fields(
                    &mut fields,
                    look,
                    &[
                        "opacity",
                        "blendMode",
                        "effects",
                        "styleIdForEffect",
                        "mask",
                        "maskType",
                        "horizontalConstraint",
                        "verticalConstraint",
                        "stackChildAlignSelf",
                        "stackChildPrimaryGrow",
                    ],
                )?;
                self.copy_fields(
                    &mut fields,
                    paints,
                    &[
                        "fillPaints",
                        "styleIdForFill",
                        "strokePaints",
                        "styleIdForStrokeFill",
                        "strokeWeight",
                        "strokeAlign",
                        "strokeJoin",
                        "strokeCap",
                        "dashPattern",
                    ],
                )?;
            }
            NewLayer::Boolean { op, paints } => {
                let filed = choice(&fields, "booleanOperation", op.filed())?;
                fields.set("booleanOperation", filed)?;
                self.copy_fields(&mut fields, paints, &["fillPaints", "styleIdForFill"])?;
            }
        }
        let record = fields.encode();
        self.add_records(&[record], (session, local))?;
        Ok(guid)
    }

    /// Gives `fields` what the record of `source` has of `names`, as written: a color, a
    /// gradient, an image, or a style alike.
    fn copy_fields<'s>(
        &'s self,
        fields: &mut Fields<'s>,
        source: u64,
        names: &[&str],
    ) -> Result<(), SaveError> {
        let Some(source) = self.fig.index.find(source) else {
            return Ok(());
        };
        let source = Fields::parse(
            &self.fig.schema,
            self.fig.index.ids.node_change,
            &self.fig.message[self.fig.index.records[source].span.range()],
            0,
        )?;
        for name in names {
            if let Some(value) = source.get(name) {
                fields.set(name, value.to_vec())?;
            }
        }
        Ok(())
    }
}

/// The fields of a vector's outline, whose blobs are the message's from `blob` on.
fn outline(fields: &mut Fields<'_>, geometry: &Geometry, blob: &mut u32) -> Result<(), SaveError> {
    let mut next = || {
        let index = count(*blob);
        *blob += 1;
        index
    };
    let mut data = fields.blank("vectorData")?;
    data.set("vectorNetworkBlob", next())?;
    data.set("normalizedSize", floats(&geometry.size.map(narrow)))?;
    fields.set("vectorData", data.encode())?;
    let mut paths = |name: &str, outlines: &[Outline]| -> Result<(), SaveError> {
        let mut held = Vec::with_capacity(outlines.len());
        for outline in outlines {
            let mut path = fields.blank(name)?;
            let rule = if outline.even_odd { "ODD" } else { "NONZERO" };
            path.set("windingRule", choice(&path, "windingRule", rule)?)?;
            path.set("commandsBlob", next())?;
            held.push(path);
        }
        if !held.is_empty() {
            fields.set_list(name, &held)?;
        }
        Ok(())
    };
    paths("fillGeometry", &geometry.fill)?;
    paths("strokeGeometry", &geometry.stroke)
}

fn count(of: u32) -> Vec<u8> {
    let mut bytes = Vec::new();
    varuint(&mut bytes, of);
    bytes
}

/// The fields of a new text: its name as its characters, in Figma's own defaults.
fn text(fields: &mut Fields<'_>, new: &NewRecord<'_>) -> Result<(), Malformed> {
    let mut font = Vec::new();
    for part in [FONT[0], FONT[1], ""] {
        font.extend(string(part));
    }
    fields.set("fontName", font)?;
    fields.set("fontSize", floats(&[FONT_SIZE]))?;
    // A struct of a value and its unit: a line as tall as the font says.
    for (name, value) in [("lineHeight", 100.0), ("letterSpacing", 0.0)] {
        let mut measure = floats(&[value]);
        measure.extend(choice(&fields.blank(name)?, "units", "PERCENT")?);
        fields.set(name, measure)?;
    }
    let mut data = fields.blank("textData")?;
    data.set("characters", string(new.name))?;
    let mut line = data.blank("lines")?;
    line.set("lineType", choice(&line, "lineType", "PLAIN")?)?;
    data.set_list("lines", &[line])?;
    fields.set("textData", data.encode())?;
    let resize = if new.auto_size {
        "WIDTH_AND_HEIGHT"
    } else {
        "NONE"
    };
    fields.set("textAutoResize", choice(fields, "textAutoResize", resize)?)?;
    fields.set(
        "textAlignHorizontal",
        choice(fields, "textAlignHorizontal", "LEFT")?,
    )?;
    fields.set(
        "textAlignVertical",
        choice(fields, "textAlignVertical", "TOP")?,
    )?;
    fields.set("autoRename", boolean(true))
}

/// The bytes of a member of the enum a field holds.
pub(super) fn choice(fields: &Fields<'_>, name: &str, member: &str) -> Result<Vec<u8>, Malformed> {
    let value = fields.member(name, member).ok_or(Malformed)?;
    let mut bytes = Vec::new();
    varuint(&mut bytes, value);
    Ok(bytes)
}
