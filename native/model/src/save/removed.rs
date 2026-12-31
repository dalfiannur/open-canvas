//! The records of deleted layers: a save leaves them out of the file, and keeps their bytes so
//! that the save after an undo can put them back.

use std::collections::HashSet;

use open_pencil_fig::{Document as FigDocument, kiwi::Reader};

use super::{SaveError, archive, fields::count, label, pages::missing_pages};
use crate::{
    document::{Document, Images, Layer, read_layers},
    history::Property,
    remove::Slot,
};

/// The layers that `other` does not have, outside instances, each standing for all it holds.
pub(super) fn missing<'a>(layers: &'a [Layer], other: &[Layer]) -> Vec<&'a Layer> {
    fn index(layers: &[Layer], ids: &mut HashSet<u32>) {
        for layer in layers {
            ids.insert(layer.id);
            index(&layer.children, ids);
        }
    }
    fn walk<'a>(layers: &'a [Layer], ids: &HashSet<u32>, found: &mut Vec<&'a Layer>) {
        for layer in layers.iter().filter(|layer| !layer.in_instance) {
            if ids.contains(&layer.id) {
                walk(&layer.children, ids, found);
            } else {
                found.push(layer);
            }
        }
    }
    let mut ids = HashSet::new();
    index(other, &mut ids);
    let mut found = Vec::new();
    walk(layers, &ids, &mut found);
    found
}

/// The file's message with more records.
pub(super) fn with_records(fig: &FigDocument, records: &[Vec<u8>]) -> Result<Vec<u8>, SaveError> {
    let message = &fig.message;
    let array = fig.index.node_changes.range();
    let mut reader = Reader::at(message, array.start);
    let held = reader.varuint()? as usize;
    let mut written = message[..array.start].to_vec();
    count(&mut written, held + records.len())?;
    written.extend_from_slice(&message[reader.position..array.end]);
    for record in records {
        written.extend_from_slice(record);
    }
    written.extend_from_slice(&message[array.end..]);
    Ok(written)
}

impl Document {
    /// Makes the file hold what the pages hold: the records of layers brought back since it left
    /// them out, each under the layer that now holds it.
    pub(crate) fn restore_file(&mut self) -> Result<(), SaveError> {
        if let Some((fig, images)) = self.restored()? {
            self.fig = fig;
            self.images = images;
            self.grown = true;
        }
        self.settle()
    }

    /// The file with the records of the layers brought back since it left them out; none where no
    /// layer is missing from it.
    fn restored(&mut self) -> Result<Option<(FigDocument, Images)>, SaveError> {
        let mut restored: Option<(FigDocument, Images)> = None;
        if self.removed.is_empty() && self.removed_pages.is_empty() {
            return Ok(restored);
        }
        // A layer brought back into one that is missing too waits for it.
        let mut tried = HashSet::new();
        loop {
            let (fig, images) = match &mut restored {
                Some((fig, images)) => (&*fig, images),
                None => (&self.fig, &mut self.images),
            };
            let mut records = missing_pages(&self.pages, &self.removed_pages, fig);
            for page in &self.pages {
                let Some(ids) = page.ids().filter(|_| !page.removed) else {
                    continue;
                };
                let (mut ids, mut next_id) = (ids.clone(), self.next_id);
                let Some((filed, _)) = read_layers(fig, images, page.guid, &mut ids, &mut next_id)?
                else {
                    continue;
                };
                for layer in missing(&page.layers, &filed) {
                    let held = self
                        .removed
                        .get(&layer.id)
                        .filter(|_| tried.insert(layer.id))
                        .ok_or_else(|| {
                            let removal = Property::Removed(Slot::default());
                            SaveError::Unwritable(vec![label(layer, &removal)])
                        })?;
                    records.extend_from_slice(held);
                }
            }
            if records.is_empty() {
                return Ok(restored);
            }
            let file = archive::with_message(images.file(), &with_records(fig, &records)?)?;
            restored = Some((FigDocument::open(&file)?, self.images.over(file)));
        }
    }
}
