//! Copies of records, for a layer that is duplicated: the same fields under new GUIDs, added to
//! the file the document is saved over.

use std::collections::{HashMap, HashSet};

use open_pencil_fig::index::{Index, RecordId};

use super::{
    SaveError,
    fields::{Fields, string},
    order,
    removed::with_records,
    values::guid_bytes,
};
use crate::{document::Document, remove::records_under};

/// What a component is published to a library as, which a copy of it is not.
const PUBLISHED: [&str; 9] = [
    "key",
    "version",
    "componentKey",
    "publishID",
    "publishFile",
    "sharedSymbolVersion",
    "userFacingVersion",
    "publishedVersion",
    "isSymbolPublishable",
];

impl Document {
    /// Adds copies of a record and everything it holds, the copy standing after it among its
    /// siblings, and returns the new GUID of each by the old.
    pub(crate) fn copy_records(
        &mut self,
        record: RecordId,
    ) -> Result<HashMap<u64, u64>, SaveError> {
        let records = records_under(&self.fig.index, record);
        let (session, mut local) = self.minted.unwrap_or_else(|| (self.unused_session(), 0));
        let guids: HashMap<u64, u64> = records
            .iter()
            .map(|&record| {
                local += 1;
                let new = u64::from(session) << 32 | u64::from(local);
                (self.fig.index.records[record].guid, new)
            })
            .collect();
        let index = &self.fig.index;
        let message = &self.fig.message;
        // Records of a component that is copied whole, which keep the keys its instances'
        // overrides address its layers by.
        let mut componented = HashSet::new();
        let mut copies = Vec::with_capacity(records.len());
        for &at in &records {
            let held = &index.records[at];
            let mut fields = Fields::parse(
                &self.fig.schema,
                index.ids.node_change,
                message,
                held.span.start as usize,
            )?;
            fields.set("guid", guid_bytes(guids[&held.guid]))?;
            let position = &message[held.position.range()];
            let (parent, position) = if at == record {
                (held.parent, self.after(record))
            } else {
                (guids[&held.parent], position.to_vec())
            };
            let mut place = guid_bytes(parent);
            place.extend(string(&String::from_utf8_lossy(&position)));
            fields.set("parentIndex", place)?;
            let component = held.ty == index.ids.symbol;
            if component || componented.contains(&held.parent) {
                componented.insert(held.guid);
            } else {
                // A layer added to a component is another one to its instances.
                fields.remove("overrideKey");
            }
            if component {
                for name in PUBLISHED {
                    fields.remove(name);
                }
            }
            copies.push(fields.encode());
        }
        let message = with_records(&self.fig, &copies)?;
        // Records are added after all others, so those read keep their places.
        self.fig.index = Index::build(&self.fig.schema, &message)?;
        self.fig.message = message;
        self.minted = Some((session, local));
        self.grown = true;
        Ok(guids)
    }

    /// A session number no record's GUID has, for GUIDs that are new.
    fn unused_session(&self) -> u32 {
        let highest = self
            .fig
            .index
            .records
            .iter()
            .flat_map(|record| [record.guid, record.override_key])
            .filter(|&guid| guid != open_pencil_fig::index::NO_GUID)
            .map(|guid| guid >> 32)
            .max()
            .unwrap_or(0);
        u32::try_from(highest + 1).unwrap_or(1)
    }

    /// A position between a record and the sibling after it.
    fn after(&self, record: RecordId) -> Vec<u8> {
        let index = &self.fig.index;
        let message = &self.fig.message;
        let position = |record: RecordId| &message[index.records[record].position.range()];
        let next = index
            .find(index.records[record].parent)
            .and_then(|parent| {
                let siblings = index.children(parent);
                let at = siblings.iter().position(|&sibling| sibling == record)?;
                siblings.get(at + 1).copied()
            })
            .map(position)
            .filter(|&next| next > position(record));
        order::between(position(record), next)
    }
}
