//! The records of an instance made a frame of its own: its component's, with what the instance's
//! record says of itself and of the layers it holds written into them.

use std::collections::HashMap;

use open_pencil_fig::{index::RecordId, kiwi::Result as Parsed};

use super::{
    SaveError,
    copy::{PUBLISHED, Records},
    fields::{Fields, count, floats},
    new::choice,
    values::{guid_bytes, guids_of},
};
use crate::document::Document;

/// What makes a record a main component or an instance of one, which a frame made of an
/// instance has none of.
const COMPONENTRY: [&str; 6] = [
    "symbolData",
    "derivedSymbolData",
    "componentPropDefs",
    "componentPropAssignments",
    "variantPropSpecs",
    "stateGroupPropertyValueOrders",
];

/// What an override says that is not a field of the record it is of.
const ADDRESS: [&str; 3] = ["guidPath", "guid", "overriddenSymbolID"];

impl Document {
    /// A component's records as those of a plain frame that says of itself, and of what it
    /// holds, what an instance's record says of the instance.
    pub(crate) fn detached(
        &self,
        component: RecordId,
        instance: RecordId,
    ) -> Result<Records, SaveError> {
        let index = &self.fig.index;
        let parse = |bytes: &[u8]| Fields::parse(&self.fig.schema, index.ids.node_change, bytes, 0);
        // What a nested instance shows, its own frame must scale by as well.
        let scale = index.records[instance].scale;
        let instance = parse(&self.fig.message[index.records[instance].span.range()])?;
        let mut records = self.records(component);
        let mut fields = records
            .0
            .iter()
            .map(|held| parse(&held.bytes))
            .collect::<Parsed<Vec<_>>>()?;
        // What an override addresses a layer by: its GUID, or else its override key.
        let mut addressed = HashMap::new();
        for (at, held) in records.0.iter().enumerate() {
            addressed.insert(held.guid, at);
            if let Some(record) = index.find(held.guid) {
                addressed.insert(index.records[record].override_key, at);
            }
        }
        if let Some(root) = fields.first_mut() {
            root.overlay(
                &instance,
                &["guid", "phase", "type", "parentIndex", "overrideKey"],
            );
        }
        for mut entry in instance.child("symbolData")?.list("symbolOverrides")? {
            let path = guids_of(&entry.child("guidPath")?)?;
            let Some((first, rest)) = path.split_first() else {
                continue;
            };
            let Some(&at) = addressed.get(first) else {
                continue;
            };
            let target = &mut fields[at];
            target.remove("derivedSymbolData");
            if rest.is_empty() {
                apply(target, &entry)?;
            } else {
                address(&mut entry, rest)?;
                nest(target, entry, rest)?;
            }
        }
        for (held, fields) in records.0.iter_mut().zip(&mut fields) {
            fields.remove("componentPropRefs");
            let nested = index
                .find(held.guid)
                .filter(|&at| index.records[at].ty == index.ids.instance);
            if let Some(at) = nested
                && (scale - 1.0).abs() > f32::EPSILON
            {
                let mut data = fields.child("symbolData")?;
                let factor = floats(&[scale * index.records[at].scale]);
                data.set("uniformScaleFactor", factor)?;
                fields.set("symbolData", data.encode())?;
                fields.remove("derivedSymbolData");
            }
            held.bytes = fields.encode();
        }
        if let (Some(held), Some(root)) = (records.0.first_mut(), fields.first_mut()) {
            for name in COMPONENTRY.into_iter().chain(PUBLISHED) {
                root.remove(name);
            }
            root.set("type", choice(root, "type", "FRAME")?)?;
            held.component = false;
            held.bytes = root.encode();
        }
        Ok(records)
    }

    /// Has each of these instance records place the component given with it.
    pub(crate) fn swap_records(&mut self, swaps: &[(u64, u64)]) -> Result<(), SaveError> {
        let mut patch = super::Patch::new(&self.fig);
        for &(instance, component) in swaps {
            if let Some(record) = self.fig.index.find(instance) {
                patch.swap(record, component)?;
            }
        }
        let message = patch.message()?;
        self.restore_message(message)
    }
}

/// Writes what an override says of a layer into the layer's record.
fn apply<'s>(target: &mut Fields<'s>, entry: &Fields<'s>) -> Parsed<()> {
    target.overlay(entry, &ADDRESS);
    if let Some(component) = entry.get("overriddenSymbolID") {
        let mut data = target.child("symbolData")?;
        data.set("symbolID", component.to_vec())?;
        target.set("symbolData", data.encode())?;
    }
    Ok(())
}

/// Gives an override the path `path`.
fn address(entry: &mut Fields<'_>, path: &[u64]) -> Parsed<()> {
    let mut guids = Vec::new();
    count(&mut guids, path.len())?;
    for &guid in path {
        guids.extend(guid_bytes(guid));
    }
    let mut address = entry.blank("guidPath")?;
    address.set("guids", guids)?;
    entry.set("guidPath", address.encode())
}

/// Adds to a nested instance's record an override of what it holds, over what it has at `path`.
fn nest<'s>(instance: &mut Fields<'s>, entry: Fields<'s>, path: &[u64]) -> Parsed<()> {
    let mut data = instance.child("symbolData")?;
    let mut overrides = data.list("symbolOverrides")?;
    let held = overrides.iter_mut().find(|held| {
        held.child("guidPath")
            .and_then(|address| guids_of(&address))
            .is_ok_and(|held| held == path)
    });
    match held {
        Some(held) => held.overlay(&entry, &[]),
        None => overrides.push(entry),
    }
    data.set_list("symbolOverrides", &overrides)?;
    instance.set("symbolData", data.encode())
}
