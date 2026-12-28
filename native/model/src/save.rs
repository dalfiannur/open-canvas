//! Saving: the file the document was opened from with its edits written in. Only the records the
//! edits change are written again, and of those only the changed fields; everything else in the
//! file stays as its bytes.

mod archive;
mod fields;
mod patch;
#[cfg(test)]
mod tests;
mod values;

use std::fmt;

use open_pencil_fig::Document as FigDocument;

use crate::{
    document::{Document, Layer, LoadError, occurrences_in_order, read_layers},
    history::{Property, differences},
};
use patch::{PageReading, Patch};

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

/// The layers of one page that differ from the file, with what differs.
struct Changed {
    page: usize,
    layers: Vec<(u32, Vec<Property>)>,
}

fn changed_layers(current: &[Layer], filed: &[Layer], changed: &mut Vec<(u32, Vec<Property>)>) {
    for (current, filed) in current.iter().zip(filed) {
        let properties = differences(current, filed);
        if !properties.is_empty() {
            changed.push((current.id, properties));
        }
        changed_layers(&current.children, &filed.children, changed);
    }
}

fn label(layer: &Layer, property: &Property) -> String {
    let name = if layer.name.is_empty() {
        &layer.kind
    } else {
        &layer.name
    };
    format!("{name}: {}", property.label())
}

impl Document {
    /// The document as a `.fig` file. The document still counts its edits as unsaved until
    /// [`Document::rebase`] is given the bytes, once they are written.
    ///
    /// # Errors
    /// When an edit cannot be written so that the file gives it back, or the file cannot be
    /// rewritten.
    pub fn encode(&mut self) -> Result<Vec<u8>, SaveError> {
        let mut patch = Patch::new(&self.fig);
        let mut changed = Vec::new();
        let mut unwritable = Vec::new();
        for (position, page) in self.pages.iter().enumerate() {
            let Some(first_id) = page.first_id() else {
                continue;
            };
            let Some((filed, _)) = read_layers(&self.fig, &mut self.images, position, first_id)?
            else {
                continue;
            };
            let mut layers = Vec::new();
            changed_layers(&page.layers, &filed, &mut layers);
            if layers.is_empty() {
                continue;
            }
            let Some(expansion) = self.fig.expand_page(position) else {
                continue;
            };
            let values = self.fig.properties(&expansion)?;
            let order = occurrences_in_order(&expansion);
            let reading = PageReading {
                expansion: &expansion,
                values: &values,
            };
            for (id, properties) in &layers {
                let layer = page
                    .layer(*id)
                    .ok_or(open_pencil_fig::Error::NoOccurrence)?;
                let at = order[(id - first_id) as usize];
                if !patch.write(&reading, at, layer, properties)? {
                    unwritable.extend(properties.iter().map(|property| label(layer, property)));
                }
            }
            changed.push(Changed {
                page: position,
                layers,
            });
        }
        if !unwritable.is_empty() {
            return Err(SaveError::Unwritable(unwritable));
        }
        if changed.is_empty() {
            return Ok(self.images.file().to_vec());
        }
        let file = archive::with_message(self.images.file(), &patch.message())?;
        self.verify(&file, &changed)?;
        Ok(file)
    }

    /// Reads the written file back and checks that every edit is there, which catches what a
    /// record alone does not settle. Only what was edited is compared: layers bound to one
    /// component property change together.
    fn verify(&self, file: &[u8], changed: &[Changed]) -> Result<(), SaveError> {
        let fig = FigDocument::open(file)?;
        let mut images = self.images.over(file.to_vec());
        let mut lost = Vec::new();
        for Changed { page, layers } in changed {
            let shown = &self.pages[*page];
            let first_id = shown
                .first_id()
                .ok_or(open_pencil_fig::Error::NoOccurrence)?;
            let (saved, _) = read_layers(&fig, &mut images, *page, first_id)?
                .ok_or(open_pencil_fig::Error::NoOccurrence)?;
            for (id, edited) in layers {
                let current = shown
                    .layer(*id)
                    .ok_or(open_pencil_fig::Error::NoOccurrence)?;
                match find(&saved, *id) {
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
        for position in 0..self.pages.len() {
            if let Some(first_id) = self.pages[position].first_id() {
                self.read_page(position, first_id)?;
            }
        }
        Ok(())
    }
}

fn find(layers: &[Layer], id: u32) -> Option<&Layer> {
    layers.iter().find_map(|layer| layer.find(id))
}
