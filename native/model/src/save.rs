//! Saving: the file the document was opened from with its edits written in. Only the records the
//! edits change are written again, and of those only the changed fields; everything else in the
//! file stays as its bytes.

mod archive;
mod copy;
mod detach;
mod fields;
mod new;
mod order;
mod pages;
mod patch;
mod removed;
mod settle;
mod styles;
#[cfg(test)]
mod tests;
mod values;

use std::{collections::HashMap, fmt};

use open_pencil_fig::{Document as FigDocument, index::Index};

use crate::{
    document::{Document, Layer, LayerIds, LoadError, read_layers},
    history::{Property, differences},
    remove::records_under,
};
pub(crate) use copy::Records;
pub(crate) use new::NewRecord;
use patch::{PageReading, Patch};
pub(crate) use removed::Dropped;
use removed::missing;

/// A sibling position on top of `low`.
pub(crate) fn order_between(low: &[u8]) -> Vec<u8> {
    order::between(low, None)
}

/// The new positions of siblings given in the order they are to have, by their index: as few as
/// there can be.
pub(crate) fn order_kept(positions: &[&[u8]]) -> Vec<(usize, Vec<u8>)> {
    order::between_kept(positions)
}

/// A position after `low` and before `high`, or after `low` where there is none.
pub(crate) fn order_between_two(low: &[u8], high: Option<&[u8]>) -> Vec<u8> {
    order::between(low, high.filter(|&high| high > low))
}

#[derive(Debug)]
pub enum SaveError {
    /// Edits the file would not give back as they are shown, as `layer: property`. Nothing was
    /// written.
    Unwritable(Vec<String>),
    Archive(String),
    Fig(open_pencil_fig::Error),
}

impl SaveError {
    fn archive(error: impl fmt::Display) -> Self {
        Self::Archive(error.to_string())
    }
}

impl fmt::Display for SaveError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unwritable(edits) => write!(f, "cannot save {}", edits.join(", ")),
            Self::Archive(error) => write!(f, "{error}"),
            Self::Fig(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for SaveError {}

impl From<open_pencil_fig::Error> for SaveError {
    fn from(error: open_pencil_fig::Error) -> Self {
        Self::Fig(error)
    }
}

impl From<open_pencil_fig::kiwi::Malformed> for SaveError {
    fn from(_: open_pencil_fig::kiwi::Malformed) -> Self {
        Self::Fig(open_pencil_fig::Error::Message)
    }
}

/// The layers of one page that differ from the file, with what differs, those whose children
/// are in another order (none for the page's own), and those the file still has that the page
/// does not.
struct Changed {
    page: usize,
    layers: Vec<(u32, Vec<Property>)>,
    reordered: Vec<Option<u32>>,
    removed: Vec<u32>,
}

impl Changed {
    /// Compares a page's layers with the file's, by id: a layer may have moved among its
    /// siblings.
    fn of(page: usize, current: &[Layer], filed: &[Layer]) -> Self {
        fn index<'a>(layers: &'a [Layer], by_id: &mut HashMap<u32, &'a Layer>) {
            for layer in layers {
                by_id.insert(layer.id, layer);
                index(&layer.children, by_id);
            }
        }
        // Whether anything of the layers differs from the file.
        fn walk(current: &[Layer], filed: &HashMap<u32, &Layer>, changed: &mut Changed) -> bool {
            let mut any = false;
            for layer in current {
                let mut properties = Vec::new();
                let mut moved = false;
                if let Some(other) = filed.get(&layer.id) {
                    properties = differences(layer, other);
                    if !same_order(layer, other) {
                        changed.reordered.push(Some(layer.id));
                        moved = true;
                    }
                }
                let operands = walk(&layer.children, filed, changed) || moved;
                any |= operands || !properties.is_empty();
                // The geometry a boolean operation was saved with is stale once what it holds
                // changes, which writing its operation again drops.
                if let Some(op) = layer.boolean.filter(|_| operands && !layer.in_instance)
                    && !properties
                        .iter()
                        .any(|property| matches!(property, Property::Operation(_)))
                {
                    properties.push(Property::Operation(op));
                }
                if !properties.is_empty() {
                    changed.layers.push((layer.id, properties));
                }
            }
            any
        }
        let mut by_id = HashMap::new();
        index(filed, &mut by_id);
        let mut changed = Self {
            page,
            layers: Vec::new(),
            reordered: Vec::new(),
            removed: missing(filed, current)
                .iter()
                .map(|layer| layer.id)
                .collect(),
        };
        walk(current, &by_id, &mut changed);
        if !order_of(current).eq(order_of(filed)) {
            changed.reordered.push(None);
        }
        changed
    }

    fn is_empty(&self) -> bool {
        self.layers.is_empty() && self.reordered.is_empty() && self.removed.is_empty()
    }
}

/// Whether a layer's own children come in the same order. Those of an instance are the
/// component's, which a copy or a deletion there changes in the file before the instance here.
fn same_order(layer: &Layer, other: &Layer) -> bool {
    if layer.in_instance || layer.kind == "Instance" {
        return true;
    }
    order_of(&layer.children).eq(order_of(&other.children))
}

fn order_of(layers: &[Layer]) -> impl Iterator<Item = u32> + '_ {
    layers.iter().map(|layer| layer.id)
}

fn label(layer: &Layer, property: &Property) -> String {
    let name = if layer.name.is_empty() {
        &layer.kind
    } else {
        &layer.name
    };
    format!("{name}: {}", property.label())
}

/// A file's message with the edits of a document written into it.
struct Rewritten {
    message: Vec<u8>,
    /// What was edited, to be found in the message again.
    changed: Vec<Changed>,
}

impl Document {
    /// The document as a `.fig` file. The document still counts its edits as unsaved until
    /// [`Document::rebase`] is given the bytes, once they are written.
    ///
    /// # Errors
    /// When an edit cannot be written so that the file gives it back, or the file cannot be
    /// rewritten.
    pub fn encode(&mut self) -> Result<Vec<u8>, SaveError> {
        let Some(Rewritten { message, changed }) = self.rewrite()? else {
            return Ok(self.images.file().to_vec());
        };
        let file = archive::with_message(self.images.file(), &message)?;
        self.verify(&file, &changed)?;
        Ok(file)
    }

    /// Writes the edits into the file the document reads from, in memory, and reads its pages
    /// again, so that what they change elsewhere shows: [`Document::encode`] without the
    /// archive, which a large file takes far longer to make than to read. Layers keep their
    /// ids.
    ///
    /// # Errors
    /// When an edit cannot be written so that the file gives it back, which leaves the
    /// document as it was.
    pub(crate) fn commit_edits(&mut self) -> Result<(), SaveError> {
        let Some(Rewritten { message, changed }) = self.rewrite()? else {
            return Ok(());
        };
        let held = std::mem::replace(&mut self.fig.message, message);
        let read = self.reread(&changed);
        let read = match read {
            Ok(read) => read,
            Err(error) => {
                self.restore_message(held)?;
                return Err(error);
            }
        };
        // Saving has to write an archive with what the file now holds.
        self.grown = true;
        for (position, layers, ids) in read {
            self.pages[position].take(layers, ids);
            self.follow_styles(position);
        }
        Ok(())
    }

    /// The pages that are read, as the file's message has them now, once every edit of
    /// `changed` is found there.
    fn reread(
        &mut self,
        changed: &[Changed],
    ) -> Result<Vec<(usize, Vec<Layer>, LayerIds)>, SaveError> {
        self.fig.index = Index::build(&self.fig.schema, &self.fig.message)?;
        let mut read = Vec::new();
        self.check_pages(&self.fig)?;
        for (position, page) in self.pages.iter().enumerate() {
            let Some(ids) = page.ids().filter(|_| !page.removed) else {
                continue;
            };
            let mut ids = ids.clone();
            let (layers, _) = read_layers(
                &self.fig,
                &mut self.images,
                page.guid,
                &mut ids,
                &mut self.next_id,
            )?
            .ok_or(open_pencil_fig::Error::NoOccurrence)?;
            read.push((position, layers, ids));
        }
        let saved = |position: usize| {
            read.iter()
                .find(|(at, ..)| *at == position)
                .map(|(_, layers, _)| layers.as_slice())
        };
        self.check(changed, saved)?;
        Ok(read)
    }

    /// The file's message with every edit written into it, and what was edited; none where the
    /// document is as the file it came from.
    fn rewrite(&mut self) -> Result<Option<Rewritten>, SaveError> {
        self.restore_file()?;
        let (fig, images) = (&self.fig, &mut self.images);
        let mut patch = Patch::new(fig);
        let mut changed = Vec::new();
        let mut unwritable = Vec::new();
        // Before the layers, which copy what the styles they follow have now.
        let styled = styles::write_styles(fig, images, &self.pages, &mut patch)?;
        for (position, page) in self.pages.iter().enumerate() {
            let Some(ids) = page.ids().filter(|_| !page.removed) else {
                continue;
            };
            let (mut ids, mut next_id) = (ids.clone(), self.next_id);
            let Some((filed, occurrences)) =
                read_layers(fig, images, page.guid, &mut ids, &mut next_id)?
            else {
                continue;
            };
            let edits = Changed::of(position, &page.layers, &filed);
            if edits.is_empty() {
                continue;
            }
            let Some(expansion) = fig
                .index
                .pages
                .iter()
                .position(|&record| fig.index.records[record].guid == page.guid)
                .and_then(|at| fig.expand_page(at))
            else {
                continue;
            };
            let values = fig.properties(&expansion)?;
            let reading = PageReading {
                expansion: &expansion,
                values: &values,
            };
            let shown = |id: u32| {
                page.layer(id)
                    .zip(occurrences.get(&id).copied())
                    .ok_or(open_pencil_fig::Error::NoOccurrence)
            };
            for &id in &edits.removed {
                let at = *occurrences
                    .get(&id)
                    .ok_or(open_pencil_fig::Error::NoOccurrence)?;
                let record = expansion.occurrences[at].record;
                let records = records_under(&fig.index, record);
                patch.remove(&records, &mut self.dropped);
            }
            for (id, properties) in &edits.layers {
                let (layer, at) = shown(*id)?;
                if !patch.write(&reading, at, layer, properties)? {
                    unwritable.extend(properties.iter().map(|property| label(layer, property)));
                }
            }
            for &id in &edits.reordered {
                let (holder, held) = match id {
                    Some(id) => {
                        let (layer, _) = shown(id)?;
                        (layer.name.as_str(), &layer.children)
                    }
                    None => (page.name.as_str(), &page.layers),
                };
                let children = held
                    .iter()
                    .map(|child| shown(child.id).map(|(_, at)| at))
                    .collect::<Result<Vec<_>, _>>()?;
                if !patch.reorder(&reading, &children)? {
                    unwritable.push(format!("{holder}: the order of its layers"));
                }
            }
            changed.push(edits);
        }
        if !unwritable.is_empty() {
            return Err(SaveError::Unwritable(unwritable));
        }
        let paged = pages::write_pages(fig, &self.pages, &mut self.dropped, &mut patch)?;
        if changed.is_empty() && !paged && !styled && !self.grown {
            return Ok(None);
        }
        Ok(Some(Rewritten {
            message: patch.message()?,
            changed,
        }))
    }

    /// Reads the written file back and checks that every edit is there, which catches what a
    /// record alone does not settle. Only what was edited is compared: layers bound to one
    /// component property change together.
    fn verify(&self, file: &[u8], changed: &[Changed]) -> Result<(), SaveError> {
        let fig = FigDocument::open(file)?;
        self.check_pages(&fig)?;
        let mut images = self.images.over(file.to_vec());
        let lost = styles::lost_styles(&fig, &mut images, &self.pages)?;
        if !lost.is_empty() {
            return Err(SaveError::Unwritable(lost));
        }
        let mut read = Vec::new();
        for edits in changed {
            let shown = &self.pages[edits.page];
            let mut ids = shown
                .ids()
                .ok_or(open_pencil_fig::Error::NoOccurrence)?
                .clone();
            let mut next_id = self.next_id;
            let (saved, _) = read_layers(&fig, &mut images, shown.guid, &mut ids, &mut next_id)?
                .ok_or(open_pencil_fig::Error::NoOccurrence)?;
            read.push((edits.page, saved));
        }
        self.check(changed, |position| {
            read.iter()
                .find(|(at, _)| *at == position)
                .map(|(_, layers)| layers.as_slice())
        })
    }

    /// Checks that every edit of `changed` is in the pages `saved` gives back.
    fn check<'a>(
        &self,
        changed: &[Changed],
        saved: impl Fn(usize) -> Option<&'a [Layer]>,
    ) -> Result<(), SaveError> {
        let mut lost = Vec::new();
        for Changed {
            page,
            layers,
            reordered,
            removed,
        } in changed
        {
            let shown = &self.pages[*page];
            let saved = saved(*page).ok_or(open_pencil_fig::Error::NoOccurrence)?;
            for &id in removed {
                if let Some(saved) = find(saved, id) {
                    lost.push(format!("{}: its removal", saved.name));
                }
            }
            for &id in reordered {
                let Some(id) = id else {
                    if !order_of(&shown.layers).eq(order_of(saved)) {
                        lost.push(format!("{}: the order of its layers", shown.name));
                    }
                    continue;
                };
                let current = shown
                    .layer(id)
                    .ok_or(open_pencil_fig::Error::NoOccurrence)?;
                if find(saved, id).is_none_or(|saved| !same_order(current, saved)) {
                    lost.push(format!("{}: the order of its layers", current.name));
                }
            }
            for (id, edited) in layers {
                let current = shown
                    .layer(*id)
                    .ok_or(open_pencil_fig::Error::NoOccurrence)?;
                match find(saved, *id) {
                    Some(saved) => lost.extend(
                        differences(current, saved)
                            .iter()
                            .filter(|property| edited.iter().any(|edit| edit.is_like(property)))
                            .map(|property| label(current, property)),
                    ),
                    None => lost.push(format!("{}: the layer", current.name)),
                }
            }
        }
        if lost.is_empty() {
            Ok(())
        } else {
            Err(SaveError::Unwritable(lost))
        }
    }

    /// Takes a written file as the one the document is opened from, and reads its pages again,
    /// so that what an edit changes elsewhere, such as in a component's instances, shows. Layers
    /// keep their ids.
    ///
    /// # Errors
    /// When the file cannot be read.
    pub fn rebase(&mut self, file: Vec<u8>) -> Result<(), LoadError> {
        self.fig = FigDocument::open(&file)?;
        self.images = self.images.over(file);
        self.grown = false;
        for position in 0..self.pages.len() {
            if self.pages[position].ids().is_some() {
                self.read_page(position)?;
            }
        }
        Ok(())
    }
}

fn find(layers: &[Layer], id: u32) -> Option<&Layer> {
    layers.iter().find_map(|layer| layer.find(id))
}
