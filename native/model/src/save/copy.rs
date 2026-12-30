//! Copies of records, for a layer that is duplicated or pasted: the same fields under new GUIDs,
//! added to the file the document is saved over.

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

/// A record and everything it holds, as they were when taken, each after what holds it.
#[derive(Debug, Clone)]
pub(crate) struct Records(Vec<Held>);

#[derive(Debug, Clone)]
struct Held {
    guid: u64,
    parent: u64,
    component: bool,
    position: Vec<u8>,
    bytes: Vec<u8>,
}

impl Document {
    /// A record and everything it holds, as the file has them now.
    pub(crate) fn records(&self, record: RecordId) -> Records {
        let index = &self.fig.index;
        let message = &self.fig.message;
        Records(
            records_under(index, record)
                .into_iter()
                .map(|record| {
                    let held = &index.records[record];
                    Held {
                        guid: held.guid,
                        parent: held.parent,
                        component: held.ty == index.ids.symbol,
                        position: message[held.position.range()].to_vec(),
                        bytes: message[held.span.range()].to_vec(),
                    }
                })
                .collect(),
        )
    }

    /// Adds copies of a record and everything it holds, the copy standing after it among its
    /// siblings, and returns the new GUID of each by the old.
    pub(crate) fn copy_records(
        &mut self,
        record: RecordId,
    ) -> Result<HashMap<u64, u64>, SaveError> {
        let records = self.records(record);
        let parent = self.fig.index.records[record].parent;
        let position = self.after(record);
        self.add_copies(&records, parent, &position)
    }

    /// Adds records taken earlier under new GUIDs, the first of them into `parent` at
    /// `position`, and returns the new GUID of each by the old.
    pub(crate) fn add_copies(
        &mut self,
        records: &Records,
        parent: u64,
        position: &[u8],
    ) -> Result<HashMap<u64, u64>, SaveError> {
        let (session, mut local) = self.minting();
        let guids: HashMap<u64, u64> = records
            .0
            .iter()
            .map(|held| {
                local += 1;
                (held.guid, u64::from(session) << 32 | u64::from(local))
            })
            .collect();
        // Records of a component that is copied whole, which keep the keys its instances'
        // overrides address its layers by.
        let mut componented = HashSet::new();
        let mut copies = Vec::with_capacity(records.0.len());
        for (at, held) in records.0.iter().enumerate() {
            let mut fields = Fields::parse(
                &self.fig.schema,
                self.fig.index.ids.node_change,
                &held.bytes,
                0,
            )?;
            fields.set("guid", guid_bytes(guids[&held.guid]))?;
            let (parent, position) = if at == 0 {
                (parent, position)
            } else {
                (guids[&held.parent], held.position.as_slice())
            };
            let mut place = guid_bytes(parent);
            place.extend(string(&String::from_utf8_lossy(position)));
            fields.set("parentIndex", place)?;
            if held.component || componented.contains(&held.parent) {
                componented.insert(held.guid);
            } else {
                // A layer added to a component is another one to its instances.
                fields.remove("overrideKey");
            }
            if held.component {
                for name in PUBLISHED {
                    fields.remove(name);
                }
            }
            copies.push(fields.encode());
        }
        self.add_records(&copies, (session, local))?;
        Ok(guids)
    }

    /// The session of the GUIDs given to new records, and how many it has given.
    pub(super) fn minting(&self) -> (u32, u32) {
        self.minted.unwrap_or_else(|| (self.unused_session(), 0))
    }

    /// Adds records after all others of the file, so that those read keep their places, with
    /// GUIDs given up to `minted`.
    pub(super) fn add_records(
        &mut self,
        records: &[Vec<u8>],
        minted: (u32, u32),
    ) -> Result<(), SaveError> {
        let message = with_records(&self.fig, records)?;
        self.fig.index = Index::build(&self.fig.schema, &message)?;
        self.fig.message = message;
        self.minted = Some(minted);
        self.grown = true;
        Ok(())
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

    /// The position of the topmost child of a record, empty where it has none.
    pub(crate) fn top_position(&self, record: RecordId) -> Vec<u8> {
        let index = &self.fig.index;
        index.children(record).last().map_or_else(Vec::new, |&top| {
            self.fig.message[index.records[top].position.range()].to_vec()
        })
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
