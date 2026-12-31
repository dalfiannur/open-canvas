//! The records of pages: one added, those renamed or painted written, deleted ones left out,
//! and brought back after a save that left them out.

use std::collections::HashMap;

use open_pencil_fig::{Document as FigDocument, index::RecordId, kiwi::Malformed};

use super::{
    Patch, SaveError,
    fields::{Fields, boolean, floats, string},
    new::choice,
    values::guid_bytes,
};
use crate::{
    document::{Document, Page},
    pages::background_of,
    paint::Rgba,
    remove::records_under,
};

impl Document {
    /// Adds the record of an empty page to what `holder` holds, at `position` among the pages
    /// and painted as the page `like` is.
    pub(crate) fn add_page_record(
        &mut self,
        holder: u64,
        position: &[u8],
        like: RecordId,
        name: &str,
    ) -> Result<u64, SaveError> {
        let (session, local) = self.minting();
        let local = local + 1;
        let guid = u64::from(session) << 32 | u64::from(local);
        let index = &self.fig.index;
        let source = Fields::parse(
            &self.fig.schema,
            index.ids.node_change,
            &self.fig.message[index.records[like].span.range()],
            0,
        )?;
        let mut place = guid_bytes(holder);
        place.extend(string(&String::from_utf8_lossy(position)));
        let mut fields = Fields::empty(&self.fig.schema, index.ids.node_change);
        fields.set("guid", guid_bytes(guid))?;
        fields.set("phase", choice(&fields, "phase", "CREATED")?)?;
        fields.set("parentIndex", place)?;
        fields.set("type", choice(&fields, "type", "CANVAS")?)?;
        fields.set("name", string(name))?;
        fields.set("visible", boolean(true))?;
        fields.set("opacity", floats(&[1.0]))?;
        fields.set("transform", floats(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0]))?;
        for name in [
            "backgroundColor",
            "backgroundOpacity",
            "backgroundEnabled",
            "backgroundPaints",
        ] {
            if let Some(value) = source.get(name) {
                fields.set(name, value.to_vec())?;
            }
        }
        let record = fields.encode();
        self.add_records(&[record], (session, local))?;
        Ok(guid)
    }

    /// Has the records of a page just copied stand for themselves: under the name `name`, its
    /// instances placing the copies in `guids` of what they placed there.
    pub(crate) fn relink_page(
        &mut self,
        page: u64,
        name: &str,
        guids: &HashMap<u64, u64>,
    ) -> Result<(), SaveError> {
        let index = &self.fig.index;
        let record = index.find(page).ok_or(Malformed)?;
        let mut patch = Patch::new(&self.fig);
        patch.page(record, Some(name), None)?;
        for held in records_under(index, record) {
            if index.records[held].ty == index.ids.instance {
                patch.relink(held, guids)?;
            }
        }
        let message = patch.message()?;
        self.restore_message(message)
    }

    /// Checks that the file read has the pages as they are.
    pub(super) fn check_pages(&self, fig: &FigDocument) -> Result<(), SaveError> {
        let mut lost = Vec::new();
        for page in &self.pages {
            let Some(record) = fig.index.find(page.guid) else {
                if !page.removed {
                    lost.push(format!("{}: the page", page.name));
                }
                continue;
            };
            let filed = fig.record(record)?;
            if page.removed {
                lost.push(format!("{}: its removal", page.name));
            } else if filed.name().is_some_and(|name| *name != page.name) {
                lost.push(format!("{}: its name", page.name));
            } else if fig.message[fig.index.records[record].position.range()] != page.position {
                lost.push(format!("{}: its place among the pages", page.name));
            } else if page
                .background
                .is_some_and(|color| !same_color(background_of(&filed), color))
            {
                lost.push(format!("{}: its color", page.name));
            }
        }
        if lost.is_empty() {
            Ok(())
        } else {
            Err(SaveError::Unwritable(lost))
        }
    }
}

/// Writes what the pages say of themselves, and leaves out the records of the deleted ones,
/// keeping them in `removed`. Whether anything of them changed.
pub(super) fn write_pages(
    fig: &FigDocument,
    pages: &[Page],
    removed: &mut HashMap<u64, Vec<Vec<u8>>>,
    patch: &mut Patch<'_>,
) -> Result<bool, SaveError> {
    let mut changed = false;
    for page in pages {
        let Some(record) = fig.index.find(page.guid) else {
            continue;
        };
        if page.removed {
            let records = records_under(&fig.index, record);
            removed.insert(page.guid, patch.remove(&records));
            changed = true;
            continue;
        }
        let filed = fig.record(record)?;
        let renamed = filed.name().is_some_and(|name| *name != page.name);
        let painted = page
            .background
            .filter(|&color| !same_color(background_of(&filed), color));
        if renamed || painted.is_some() {
            patch.page(record, renamed.then_some(page.name.as_str()), painted)?;
            changed = true;
        }
        let held = &fig.index.records[record];
        if fig.message[held.position.range()] != page.position
            && let Some(holder) = fig.index.find(held.parent)
        {
            patch.reparent(record, holder, &page.position)?;
            changed = true;
        }
    }
    Ok(changed)
}

/// The records of the live pages of `pages` a save left out of `fig`, to be put back.
pub(super) fn missing_pages(
    pages: &[Page],
    removed: &HashMap<u64, Vec<Vec<u8>>>,
    fig: &FigDocument,
) -> Vec<Vec<u8>> {
    pages
        .iter()
        .filter(|page| !page.removed && fig.index.find(page.guid).is_none())
        .filter_map(|page| removed.get(&page.guid))
        .flatten()
        .cloned()
        .collect()
}

fn same_color(filed: Option<Rgba>, color: Rgba) -> bool {
    filed.is_some_and(|filed| filed.0.map(f32::to_bits) == color.0.map(f32::to_bits))
}
