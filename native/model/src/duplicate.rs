//! Duplicating a layer: its records copied in the file, and the layer as it is now under the
//! copy's ids.

use std::collections::HashMap;

use open_pencil_fig::index::RecordFlags;

use crate::{
    document::{Document, Layer, read_layers},
    layout::{Cell, Stack},
    remove::{Refusal, records_under},
};

/// How far to the right of a layer of the page itself its copy stands from it.
const APART: f64 = 40.0;

impl Document {
    /// A copy of a layer of a page, ready to stand after it: in the same place in its parent, or
    /// beside it on the page itself, and in a grid in the first cell left empty.
    ///
    /// # Errors
    /// Why the layer cannot be copied.
    pub fn duplicate(&mut self, page: usize, id: u32) -> Result<Layer, Refusal> {
        let failed = |error: &dyn std::fmt::Display| Refusal::Failed(error.to_string());
        let layer = self
            .pages
            .get(page)
            .and_then(|page| page.layer(id))
            .ok_or(Refusal::Failed("there is no such layer".into()))?;
        if layer.in_instance {
            return Err(Refusal::InsideInstance);
        }
        // Layers an undo brought back since a save are copied from the file too.
        if let Some((fig, images)) = self.restored().map_err(|error| failed(&error))? {
            self.fig = fig;
            self.images = images;
            self.grown = true;
        }
        let shown = &self.pages[page];
        let source = shown
            .layer(id)
            .ok_or(Refusal::Failed("there is no such layer".into()))?;
        let index = &self.fig.index;
        let record = index
            .find(source.guid)
            .ok_or(Refusal::Failed("the file has no such layer".into()))?;
        let slotted = records_under(index, record).iter().any(|&record| {
            index.records[record]
                .flags
                .contains(RecordFlags::SLOT_CONTENT)
        });
        if slotted {
            return Err(Refusal::SlotContent(source.name.clone()));
        }
        let mut copy = source.clone();
        if let Some(parent) = shown.parent_of(id) {
            if let (Some(stack), Some(cell)) = (parent.stack.as_deref(), copy.place.cell) {
                copy.place.cell = Some(free_cell(parent, stack).map_or(cell, |free| Cell {
                    row: free[0],
                    column: free[1],
                    ..cell
                }));
            }
        } else {
            copy.transform.tx += copy.size[0] + APART;
        }
        let guids = self.copy_records(record).map_err(|error| failed(&error))?;
        let root = guids[&copy.guid];
        let ids = self.pages[page]
            .ids_mut()
            .ok_or(Refusal::Failed("the page is not read".into()))?;
        let (read, _) = read_layers(&self.fig, &mut self.images, page, ids, &mut self.next_id)
            .map_err(|error| failed(&error))?
            .ok_or(Refusal::Failed("the page cannot be read".into()))?;
        read.iter()
            .find_map(|layer| placed(layer, root))
            .and_then(|read| take_ids(&mut copy, read, &guids))
            .ok_or(Refusal::Failed("the copy cannot be read back".into()))?;
        Ok(copy)
    }
}

/// The layer of this GUID, outside instances.
fn placed(layer: &Layer, guid: u64) -> Option<&Layer> {
    if layer.guid == guid && !layer.in_instance {
        return Some(layer);
    }
    layer.children.iter().find_map(|child| placed(child, guid))
}

/// Gives a layer and those it holds the ids and GUIDs of their copies as the file reads them.
/// None where one has no copy.
fn take_ids(layer: &mut Layer, read: &Layer, guids: &HashMap<u64, u64>) -> Option<()> {
    layer.id = read.id;
    layer.guid = read.guid;
    for child in &mut layer.children {
        // What an instance holds is read from its component, which the copy places too.
        let guid = if child.in_instance {
            child.guid
        } else {
            *guids.get(&child.guid)?
        };
        let copy = read.children.iter().find(|copy| copy.guid == guid)?;
        take_ids(child, copy, guids)?;
    }
    Some(())
}

/// The first cell of a grid, row by row, that no child of its flow covers.
fn free_cell(grid: &Layer, stack: &Stack) -> Option<[u64; 2]> {
    let taken: Vec<[usize; 4]> = grid
        .children
        .iter()
        .filter(|child| child.visible && !child.place.absolute)
        .filter_map(|child| {
            let cell = child.place.cell?;
            let row = stack.rows.iter().position(|track| track.id == cell.row)?;
            let column = stack
                .columns
                .iter()
                .position(|track| track.id == cell.column)?;
            let [wide, tall] = cell.span;
            Some([row, column, tall, wide])
        })
        .collect();
    stack.rows.iter().enumerate().find_map(|(row, over)| {
        stack
            .columns
            .iter()
            .enumerate()
            .find(|&(column, _)| {
                !taken.iter().any(|&[top, left, tall, wide]| {
                    (top..top + tall.max(1)).contains(&row)
                        && (left..left + wide.max(1)).contains(&column)
                })
            })
            .map(|(_, along)| [over.id, along.id])
    })
}

#[cfg(test)]
mod tests;
