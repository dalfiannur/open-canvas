//! Has a layer follow a style or none, with a copy of the style's values where it follows one.

use std::collections::HashMap;

use open_pencil_fig::index::RecordFlags;

use super::{
    super::{fields::string, new::choice},
    *,
};
use crate::{
    paint::Fill,
    styles::{Style, StyleSlot},
};

/// The field that names the style a part of a layer follows.
pub(in crate::save) fn reference_of(slot: StyleSlot) -> &'static str {
    match slot {
        StyleSlot::Fill => "styleIdForFill",
        StyleSlot::Stroke => "styleIdForStrokeFill",
        StyleSlot::Text => "styleIdForText",
    }
}

impl<'d> Patch<'d> {
    /// The record of the style of this GUID, as the patch has it.
    pub(super) fn style_record(&self, guid: u64) -> Result<Fields<'d>> {
        let record = self.fig.index.find(guid).ok_or(Malformed)?;
        match self.records.get(&record) {
            Some(fields) => Ok(fields.clone()),
            None => self.parse(self.fig.index.records[record].span.start),
        }
    }

    /// The style a reference names, by GUID or by the key of a library.
    fn style_named(&self, reference: &Fields<'d>) -> Result<Option<u64>> {
        if let Some(guid) = reference.get("guid") {
            return Ok(Some(Reader::new(guid).guid()?));
        }
        if reference.get("assetRef").is_none() {
            return Ok(None);
        }
        let asset = reference.child("assetRef")?;
        let Some(key) = asset.get("key") else {
            return Ok(None);
        };
        let keys = self.keys.get_or_init(|| {
            let index = &self.fig.index;
            index
                .records
                .iter()
                .filter(|record| record.flags.contains(RecordFlags::STYLE))
                .filter_map(|record| {
                    let fields = self.parse(record.span.start).ok()?;
                    Some((fields.get("key")?.to_vec(), record.guid))
                })
                .collect::<HashMap<_, _>>()
        });
        Ok(keys.get(key).copied())
    }

    /// The record a field of a record or override names, where the file has it.
    pub(super) fn style(&self, entry: &Fields<'d>, field: &str) -> Result<Option<Fields<'d>>> {
        if entry.get(field).is_none() {
            return Ok(None);
        }
        match self.style_named(&entry.child(field)?)? {
            Some(guid) if self.fig.index.find(guid).is_some() => self.style_record(guid).map(Some),
            _ => Ok(None),
        }
    }

    /// Copies the values of the style of this GUID into the fields a `slot` follows it in.
    pub(super) fn copy_style(
        &self,
        fields: &mut Fields<'d>,
        slot: StyleSlot,
        guid: u64,
    ) -> Result<()> {
        let style = self.style_record(guid)?;
        let names: &[&str] = match slot {
            StyleSlot::Fill => &["fillPaints"],
            StyleSlot::Stroke => &["strokePaints"],
            StyleSlot::Text => &TEXT_STYLE_FIELDS,
        };
        for &name in names {
            // A paint style keeps its paints as fills, whichever follows it.
            let from = if slot == StyleSlot::Text {
                name
            } else {
                "fillPaints"
            };
            match style.get(from) {
                Some(value) => fields.set(name, value.to_vec())?,
                None => fields.remove(name),
            }
        }
        if slot == StyleSlot::Text {
            fields.remove("derivedTextData");
        }
        Ok(())
    }

    /// Has a part of a layer follow the style `guid`, or none.
    pub(super) fn link(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        slot: StyleSlot,
        guid: Option<u64>,
    ) -> Result<()> {
        let Some(guid) = guid else {
            return self.unstyle(fields, target, slot);
        };
        let name = reference_of(slot);
        let style = self.style_record(guid)?;
        let mut reference = fields.blank(name)?;
        // As Figma names a style that has a key, even one of the file's own.
        match style.get("key") {
            Some(key) => {
                let mut asset = reference.blank("assetRef")?;
                asset.set("key", key.to_vec())?;
                if let Some(version) = style.get("version") {
                    asset.set("version", version.to_vec())?;
                }
                reference.set("assetRef", asset.encode())?;
            }
            None => reference.set("guid", guid_bytes(guid))?,
        }
        fields.set(name, reference.encode())?;
        self.copy_style(fields, slot, guid)
    }

    /// Takes a part of a layer off its style, keeping what the style gave it as its own.
    pub(super) fn unstyle(
        &self,
        fields: &mut Fields<'d>,
        target: &Target<'_>,
        slot: StyleSlot,
    ) -> Result<()> {
        let name = reference_of(slot);
        if self.effective(target, name)?.is_some() {
            let names: &[&str] = match slot {
                StyleSlot::Fill => &["fillPaints"],
                StyleSlot::Stroke => &["strokePaints"],
                StyleSlot::Text => &TEXT_STYLE_FIELDS,
            };
            for &field in names {
                if let Some(value) = self.effective(target, field)? {
                    fields.set(field, value)?;
                }
            }
        }
        self.detach(fields, target, name)
    }
}

impl Patch<'_> {
    /// The values the layer at `at` has in the fields a style of a `slot` gives.
    pub(in crate::save) fn style_values(
        &self,
        page: &PageReading<'_>,
        at: OccurrenceId,
        layer: &Layer,
        slot: StyleSlot,
    ) -> Result<Vec<(&'static str, Vec<u8>)>> {
        let target = Target {
            page,
            at,
            layer,
            is_override: false,
        };
        let names: &[&'static str] = match slot {
            StyleSlot::Fill => &["fillPaints"],
            StyleSlot::Stroke => &["strokePaints"],
            StyleSlot::Text => &TEXT_STYLE_FIELDS,
        };
        let mut held = Vec::new();
        for &name in names {
            if let Some(value) = self.effective(&target, name)? {
                // A paint style keeps its paints as fills, whichever they were taken from.
                let name = if slot == StyleSlot::Text {
                    name
                } else {
                    "fillPaints"
                };
                held.push((name, value));
            }
        }
        Ok(held)
    }

    /// Writes what a style's record has that is not as `style` says.
    pub(in crate::save) fn restyle(
        &mut self,
        record: RecordId,
        style: &Style,
        filed: &Style,
    ) -> Result<()> {
        let mut fields = self.take(record)?;
        if style.name != filed.name {
            fields.set("name", string(&style.name))?;
        }
        if style.removed != filed.removed {
            fields.set("isSoftDeleted", boolean(style.removed))?;
        }
        if style.paints != filed.paints {
            let held = fields.list("fillPaints")?;
            let mut written = Vec::new();
            for (at, entry) in style.paints.iter().enumerate() {
                let was = filed.paints.get(at);
                let mut paint = match held.get(at) {
                    Some(paint) => paint.clone(),
                    None => {
                        let mut paint = fields.blank("fillPaints")?;
                        chosen(&mut paint, &[("type", "SOLID"), ("blendMode", "NORMAL")])?;
                        paint
                    }
                };
                paint.set("visible", boolean(entry.shown))?;
                if let Fill::Solid(color) = entry.fill
                    && was.is_none_or(|was| was.fill != entry.fill)
                {
                    paints::color(&mut paint, color)?;
                }
                written.push(paint);
            }
            fields.set_list("fillPaints", &written)?;
        }
        if let Some(text) = &style.text
            && !filed.text.as_ref().is_some_and(|was| text.says(was))
        {
            text::set_font(&mut fields, &text.font)?;
            text::set_size(&mut fields, text.size)?;
            text::set_line(&mut fields, text.line_height)?;
            text::set_spacing(&mut fields, text.letter_spacing)?;
            text::set_finish(&mut fields, &text.finish)?;
            fields.remove("derivedTextData");
        }
        self.records.insert(record, fields);
        Ok(())
    }
}

/// The words of a choice, for a record made from nothing.
pub(in crate::save) fn chosen(fields: &mut Fields<'_>, choices: &[(&str, &str)]) -> Result<()> {
    for &(name, member) in choices {
        fields.set(name, choice(fields, name, member)?)?;
    }
    Ok(())
}

pub(in crate::save) fn words(fields: &mut Fields<'_>, texts: &[(&str, &str)]) -> Result<()> {
    for &(name, text) in texts {
        fields.set(name, string(text))?;
    }
    Ok(())
}
