//! The message a patch writes: the file's, with its records changed or left out.

use open_pencil_fig::{
    index::RecordId,
    kiwi::{Reader, Result},
};

use super::{Patch, count};
use crate::save::{Dropped, values::guid_bytes};

impl Patch<'_> {
    /// Leaves records out of the file, and keeps them in `dropped`.
    pub(in crate::save) fn remove(&mut self, records: &[RecordId], dropped: &mut Dropped) {
        self.removed.extend(records);
        for &record in records {
            let record = &self.fig.index.records[record];
            let bytes = self.fig.message[record.span.range()].to_vec();
            dropped.insert(record.guid, (record.parent, bytes));
        }
    }

    /// Puts a record under another at `position` among its children.
    pub(in crate::save) fn reparent(
        &mut self,
        record: RecordId,
        parent: RecordId,
        position: &[u8],
    ) -> Result<()> {
        let mut place = guid_bytes(self.fig.index.records[parent].guid);
        place.extend_from_slice(position);
        place.push(0);
        let mut fields = self.take(record)?;
        fields.set("parentIndex", place)?;
        self.records.insert(record, fields);
        Ok(())
    }

    /// The file's message with the changed records in place of their old ones, and without the
    /// removed ones.
    pub(in crate::save) fn message(&self) -> Result<Vec<u8>> {
        let message = &self.fig.message;
        let span = |record: &RecordId| self.fig.index.records[*record].span.range();
        let mut changed: Vec<_> = self
            .records
            .iter()
            .filter(|(record, _)| !self.removed.contains(record))
            .map(|(record, fields)| (span(record), Some(fields)))
            .chain(self.removed.iter().map(|record| (span(record), None)))
            .collect();
        changed.sort_by_key(|(range, _)| range.start);
        let mut written = Vec::with_capacity(message.len());
        let mut copied = 0;
        if !self.removed.is_empty() {
            // The array of records states how many there are.
            let at = self.fig.index.node_changes.start as usize;
            let mut reader = Reader::at(message, at);
            let held = reader.varuint()? as usize;
            written.extend_from_slice(&message[..at]);
            count(&mut written, held - self.removed.len())?;
            copied = reader.position;
        }
        for (range, fields) in changed {
            written.extend_from_slice(&message[copied..range.start]);
            if let Some(fields) = fields {
                written.extend(fields.encode());
            }
            copied = range.end;
        }
        written.extend_from_slice(&message[copied..]);
        Ok(written)
    }
}
