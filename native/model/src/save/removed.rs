//! The records of deleted layers and pages: a save leaves them out of the file, and keeps them
//! so that the save after an undo can put them back.

use std::collections::{HashMap, HashSet};

use open_pencil_fig::{Document as FigDocument, kiwi::Reader};

use super::{
    SaveError, archive,
    fields::{count, varuint},
    label,
};
use crate::{
    document::{Document, Images, Layer, read_layers},
    history::Property,
    remove::Slot,
};

/// The records a save left out of the file, by their GUIDs, each with the GUID of what held it.
pub(crate) type Dropped = HashMap<u64, (u64, Vec<u8>)>;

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

/// The file's message with more blobs, which records name by position from where its blobs
/// ended.
pub(super) fn with_blobs(fig: &FigDocument, blobs: &[Vec<u8>]) -> Result<Vec<u8>, SaveError> {
    let message = &fig.message;
    let array = fig.index.blob_array.range();
    let added: usize = blobs.iter().map(|blob| blob.len() + 5).sum();
    let mut written = Vec::with_capacity(message.len() + added + 10);
    let append = |written: &mut Vec<u8>| -> Result<(), SaveError> {
        for blob in blobs {
            count(written, blob.len())?;
            written.extend_from_slice(blob);
        }
        Ok(())
    };
    if array.is_empty() {
        // A message ends with a zero, which is no field's id.
        let end = message.len().saturating_sub(1);
        written.extend_from_slice(&message[..end]);
        varuint(&mut written, fig.index.blob_field);
        count(&mut written, blobs.len())?;
        append(&mut written)?;
        written.extend_from_slice(&message[end..]);
    } else {
        let mut reader = Reader::at(message, array.start);
        let held = reader.varuint()? as usize;
        written.extend_from_slice(&message[..array.start]);
        count(&mut written, held + blobs.len())?;
        written.extend_from_slice(&message[reader.position..array.end]);
        append(&mut written)?;
        written.extend_from_slice(&message[array.end..]);
    }
    Ok(written)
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

    /// The file with the records of the layers and pages brought back since it left them out;
    /// none where none is missing from it.
    fn restored(&mut self) -> Result<Option<(FigDocument, Images)>, SaveError> {
        let mut restored: Option<(FigDocument, Images)> = None;
        if self.dropped.is_empty() {
            return Ok(restored);
        }
        // What each record left out held, which comes back with it.
        let mut held: HashMap<u64, Vec<u64>> = HashMap::new();
        for (&guid, &(parent, _)) in &self.dropped {
            held.entry(parent).or_default().push(guid);
        }
        loop {
            let (fig, images) = match &mut restored {
                Some((fig, images)) => (&*fig, images),
                None => (&self.fig, &mut self.images),
            };
            let absent = |guid: u64| fig.index.find(guid).is_none();
            let mut wanted = Vec::new();
            for page in &self.pages {
                if page.removed {
                    continue;
                }
                if absent(page.guid) {
                    wanted.push(page.guid);
                }
                let Some(ids) = page.ids() else {
                    continue;
                };
                let (mut ids, mut next_id) = (ids.clone(), self.next_id);
                // A page that is missing too has all its layers to be found.
                let filed = read_layers(fig, images, page.guid, &mut ids, &mut next_id)?
                    .map(|(filed, _)| filed);
                for layer in missing(&page.layers, filed.as_deref().unwrap_or_default()) {
                    if absent(layer.guid) && !self.dropped.contains_key(&layer.guid) {
                        let removal = Property::Removed(Slot::default());
                        return Err(SaveError::Unwritable(vec![label(layer, &removal)]));
                    }
                    // With all it holds as the page has it, which may have come from elsewhere.
                    own(layer, &mut wanted);
                }
            }
            let mut seen: HashSet<u64> = wanted.iter().copied().collect();
            let mut at = 0;
            while let Some(&guid) = wanted.get(at) {
                let under = held.get(&guid).into_iter().flatten();
                wanted.extend(under.copied().filter(|&guid| seen.insert(guid)));
                at += 1;
            }
            let mut taken = HashSet::new();
            let records: Vec<Vec<u8>> = wanted
                .into_iter()
                .filter(|&guid| absent(guid) && taken.insert(guid))
                .filter_map(|guid| self.dropped.get(&guid))
                .map(|(_, bytes)| bytes.clone())
                .collect();
            if records.is_empty() {
                return Ok(restored);
            }
            let file = archive::with_message(images.file(), &with_records(fig, &records)?)?;
            restored = Some((FigDocument::open(&file)?, self.images.over(file)));
        }
    }
}

/// The GUIDs of the records of `layer` and of what it holds outside instances.
fn own(layer: &Layer, found: &mut Vec<u64>) {
    found.push(layer.guid);
    for child in layer.children.iter().filter(|child| !child.in_instance) {
        own(child, found);
    }
}
