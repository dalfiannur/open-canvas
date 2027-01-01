//! The records of styles: those the window renamed, gave other values, or deleted written, and
//! one made.

use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
    time::{SystemTime, UNIX_EPOCH},
};

use open_pencil_fig::{
    Document as FigDocument,
    kiwi::{Malformed, Schema},
};

use super::{
    Patch, SaveError,
    fields::{Fields, boolean, floats, string},
    order_between_two,
    patch::{
        PageReading, effects, grids,
        paints::color,
        styles::{chosen, words},
    },
    values::guid_bytes,
};
use crate::{
    document::{Document, Images, Page, read_layers},
    grids::ADDED_GRID,
    history::{EffectSource, EntrySource},
    paint::{ADDED, Rgba},
    styles::{Style, StyleKind, StyleSlot, library_of},
};

/// The style a record of `fig` holds.
fn filed_style(
    fig: &FigDocument,
    images: &mut Images,
    guid: u64,
) -> Result<Option<Style>, SaveError> {
    let Some(at) = fig.index.find(guid) else {
        return Ok(None);
    };
    Ok(Style::read(fig, images, at, &fig.record(at)?))
}

/// Writes the styles of the pages that are not as the file has them. Whether any was.
pub(super) fn write_styles(
    fig: &FigDocument,
    images: &mut Images,
    pages: &[Page],
    patch: &mut Patch<'_>,
) -> Result<bool, SaveError> {
    let mut changed = false;
    for style in &pages[library_of(pages)].styles {
        let Some(at) = fig.index.find(style.guid) else {
            continue;
        };
        let Some(filed) = filed_style(fig, images, style.guid)? else {
            continue;
        };
        if !style.says(&filed) {
            patch.restyle(at, style, &filed)?;
            changed = true;
        }
    }
    Ok(changed)
}

/// What of the styles of the pages the file `fig` does not give back.
pub(super) fn lost_styles(
    fig: &FigDocument,
    images: &mut Images,
    pages: &[Page],
) -> Result<Vec<String>, SaveError> {
    let mut lost = Vec::new();
    for style in &pages[library_of(pages)].styles {
        let saved = filed_style(fig, images, style.guid)?;
        if !saved.is_some_and(|saved| style.says(&saved)) {
            lost.push(format!("{}: style", style.name));
        }
    }
    Ok(lost)
}

/// The values of a style made of nothing: a grey paint, a soft shadow, or Inter.
fn plain_values(
    schema: &Schema,
    node: usize,
    slot: StyleSlot,
) -> Result<Vec<(&'static str, Vec<u8>)>, Malformed> {
    let mut fields = Fields::empty(schema, node);
    if slot == StyleSlot::Grid {
        let added = (ADDED_GRID, true, EntrySource::New);
        let written = grids::written(&fields, &[], &[added])?;
        fields.set_list("layoutGrids", &written)?;
    } else if slot == StyleSlot::Effect {
        let shadow = (ADDED, true, EffectSource::New);
        let written = effects::written(&fields, Vec::new(), &[shadow])?;
        fields.set_list("effects", &written)?;
    } else if slot == StyleSlot::Text {
        let mut name = Vec::new();
        for part in ["Inter", "Regular", ""] {
            name.extend(string(part));
        }
        fields.set("fontName", name)?;
        fields.set("fontSize", floats(&[12.0]))?;
    } else {
        let mut paint = fields.blank("fillPaints")?;
        chosen(&mut paint, &[("type", "SOLID"), ("blendMode", "NORMAL")])?;
        color(&mut paint, Rgba([0.851, 0.851, 0.851, 1.0]))?;
        paint.set("visible", boolean(true))?;
        fields.set_list("fillPaints", &[paint])?;
    }
    let names = [
        "fontName",
        "fontSize",
        "fillPaints",
        "effects",
        "layoutGrids",
    ];
    Ok(names
        .into_iter()
        .filter_map(|name| Some((name, fields.get(name)?.to_vec())))
        .collect())
}

/// A key of 40 hexadecimal digits no other style has, as a library tells styles apart.
fn new_key(guid: u64) -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let mut key = String::new();
    for part in 0..3_u8 {
        let mut hasher = DefaultHasher::new();
        (guid, now, part).hash(&mut hasher);
        key.push_str(&format!("{:016x}", hasher.finish()));
    }
    key.truncate(40);
    key
}

impl Document {
    /// The page that holds the styles, made where the file keeps none besides those it shows.
    fn library_of_styles(&mut self) -> Result<usize, SaveError> {
        if let Some(at) = self.pages.iter().position(|page| page.internal) {
            return Ok(at);
        }
        let &first = self.page_order().first().ok_or(Malformed)?;
        let like = self.page_record(first).ok_or(Malformed)?;
        let holder = self.fig.index.records[like].parent;
        let last = self.pages.iter().map(|page| page.position.as_slice()).max();
        let position = order_between_two(last.unwrap_or_default(), None);
        let name = "Internal Only Canvas";
        let guid = self.add_page_record(holder, &position, like, name, true)?;
        let held = library_of(&self.pages);
        let styles = std::mem::take(&mut self.pages[held].styles);
        let mut page = Page::new(guid, name.to_owned(), None, position, None);
        page.internal = true;
        page.styles = styles;
        self.pages.push(page);
        Ok(self.pages.len() - 1)
    }

    /// Adds a style of the kind a `slot` follows, named `name`: of the values of a layer of a
    /// page where one is given, else of plain ones. Returns its GUID, which
    /// [`History::add_style`] records.
    ///
    /// # Errors
    /// When the edits made so far cannot be written, which the style is made from.
    ///
    /// [`History::add_style`]: crate::history::History::add_style
    pub fn create_style(
        &mut self,
        name: &str,
        slot: StyleSlot,
        from: Option<(usize, u32)>,
    ) -> Result<u64, SaveError> {
        match from {
            // The style is made of the records, which take the edits first.
            Some(_) => self.commit_edits()?,
            None => self.restore_file()?,
        }
        let library = self.library_of_styles()?;
        let kind = slot.kind();
        let (session, local) = self.minting();
        let local = local + 1;
        let guid = u64::from(session) << 32 | u64::from(local);

        let held = self.style_values(slot, from)?;
        let index = &self.fig.index;
        let mut fields = Fields::empty(&self.fig.schema, index.ids.node_change);
        let last = self.pages[library]
            .styles
            .iter()
            .map(|style| style.position.as_slice())
            .max()
            .unwrap_or_default();
        let position = order_between_two(last, None);
        let mut place = guid_bytes(self.pages[library].guid);
        place.extend(string(&String::from_utf8_lossy(&position)));
        fields.set("guid", guid_bytes(guid))?;
        fields.set("parentIndex", place)?;
        let version = format!("{session}:{local}");
        words(
            &mut fields,
            &[
                ("name", name),
                ("key", &new_key(guid)),
                ("version", &version),
                ("userFacingVersion", &version),
            ],
        )?;
        let (node, style) = match kind {
            StyleKind::Text => ("TEXT", "TEXT"),
            StyleKind::Paint => ("ROUNDED_RECTANGLE", "FILL"),
            StyleKind::Effect => ("ROUNDED_RECTANGLE", "EFFECT"),
            StyleKind::Grid => ("FRAME", "GRID"),
        };
        chosen(
            &mut fields,
            &[
                ("phase", "CREATED"),
                ("type", node),
                ("styleType", style),
                ("strokeAlign", "INSIDE"),
                ("strokeJoin", "MITER"),
            ],
        )?;
        fields.set("visible", boolean(false))?;
        fields.set("isPublishable", boolean(false))?;
        fields.set("opacity", floats(&[1.0]))?;
        fields.set("strokeWeight", floats(&[1.0]))?;
        fields.set("size", floats(&[100.0, 100.0]))?;
        fields.set("transform", floats(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0]))?;
        for (name, value) in held {
            fields.set(name, value)?;
        }
        let record = fields.encode();
        self.add_records(&[record], (session, local))?;
        let style = filed_style(&self.fig, &mut self.images, guid)?.ok_or(Malformed)?;
        self.pages[library].styles.push(style);
        Ok(guid)
    }

    /// The fields that give a style of a `slot` its values.
    fn style_values(
        &mut self,
        slot: StyleSlot,
        from: Option<(usize, u32)>,
    ) -> Result<Vec<(&'static str, Vec<u8>)>, SaveError> {
        let images = &mut self.images;
        let schema = &self.fig.schema;
        let node = self.fig.index.ids.node_change;
        let mut held = Vec::new();
        if slot == StyleSlot::Text {
            // What a text style shows itself with.
            let mut text = Fields::empty(schema, node).blank("textData")?;
            words(&mut text, &[("characters", "Ag")])?;
            let mut line = text.blank("lines")?;
            chosen(&mut line, &[("lineType", "PLAIN")])?;
            text.set_list("lines", &[line])?;
            held.push(("textData", text.encode()));
            let mut bytes = Fields::empty(schema, node);
            chosen(&mut bytes, &[("textAutoResize", "WIDTH_AND_HEIGHT")])?;
            held.extend(
                bytes
                    .get("textAutoResize")
                    .map(|value| ("textAutoResize", value.to_vec())),
            );
        }
        let Some((page, layer)) = from else {
            held.extend(plain_values(schema, node, slot)?);
            return Ok(held);
        };
        let shown = self.pages.get(page).ok_or(Malformed)?;
        let fig = &self.fig;
        let mut ids = shown.ids().ok_or(Malformed)?.clone();
        let mut next_id = self.next_id;
        let (_, occurrences) =
            read_layers(fig, images, shown.guid, &mut ids, &mut next_id)?.ok_or(Malformed)?;
        let expansion = fig
            .index
            .pages
            .iter()
            .position(|&record| fig.index.records[record].guid == shown.guid)
            .and_then(|at| fig.expand_page(at))
            .ok_or(Malformed)?;
        let values = fig.properties(&expansion)?;
        let reading = PageReading {
            expansion: &expansion,
            values: &values,
        };
        let at = *occurrences.get(&layer).ok_or(Malformed)?;
        let layer = shown.layer(layer).ok_or(Malformed)?;
        held.extend(Patch::new(fig).style_values(&reading, at, layer, slot)?);
        Ok(held)
    }
}
