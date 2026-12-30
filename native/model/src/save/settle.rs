//! Records that stand where their layers do: a layer moved into another parent has its record
//! moved there before the file is read or copied from, so that what holds a record is what the
//! page shows holding it.

use std::collections::HashMap;

use open_pencil_fig::index::{Index, RecordId};

use super::{Patch, SaveError, order};
use crate::document::{Document, Layer};

impl Document {
    /// Puts the records of layers that changed parents under their new ones.
    pub(super) fn settle(&mut self) -> Result<(), SaveError> {
        let mut moved = Vec::new();
        for (position, page) in self.pages.iter().enumerate() {
            if page.ids().is_none() {
                continue;
            }
            if let Some(&canvas) = self.fig.index.pages.get(position) {
                misplaced(&self.fig.index, canvas, &page.layers, &mut moved);
            }
        }
        if moved.is_empty() {
            return Ok(());
        }
        let index = &self.fig.index;
        let message = &self.fig.message;
        let position = |record: RecordId| &message[index.records[record].position.range()];
        // Each goes on top of its new parent's: the order among siblings is written on saving.
        let mut tops: HashMap<RecordId, Vec<u8>> = HashMap::new();
        let mut patch = Patch::new(&self.fig);
        for (record, parent) in moved {
            let top = tops.entry(parent).or_insert_with(|| {
                index
                    .children(parent)
                    .last()
                    .map_or_else(Vec::new, |&top| position(top).to_vec())
            });
            *top = order::between(top, None);
            patch.reparent(record, parent, top)?;
        }
        let message = patch.message()?;
        self.fig.index = Index::build(&self.fig.schema, &message)?;
        self.fig.message = message;
        self.grown = true;
        Ok(())
    }
}

/// The records of `layers`, and of what they hold outside instances, that are not under the
/// record `parent` or their own, with the record they belong under.
fn misplaced(
    index: &Index,
    parent: RecordId,
    layers: &[Layer],
    found: &mut Vec<(RecordId, RecordId)>,
) {
    for layer in layers {
        let Some(record) = index.find(layer.guid) else {
            continue;
        };
        if index.records[record].parent != index.records[parent].guid {
            found.push((record, parent));
        }
        if layer.kind != "Instance" {
            misplaced(index, record, &layer.children, found);
        }
    }
}
