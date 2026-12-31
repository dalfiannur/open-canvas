//! Duplicating a layer: its records copied in the file, and the layer as it is now under the
//! copy's ids.

use std::collections::HashMap;

use open_pencil_fig::index::RecordFlags;

use crate::{
    document::{Document, Layer, Page, read_layers},
    layout::{Cell, Stack},
    remove::{Refusal, records_under},
};

/// How far to the right of a layer of the page itself its copy stands from it.
const APART: f64 = 40.0;

impl Document {
    /// A copy of a layer of a page: [`Document::duplicate_all`] of one.
    ///
    /// # Errors
    /// Why the layer cannot be copied.
    pub fn duplicate(&mut self, page: usize, id: u32) -> Result<Layer, Refusal> {
        self.duplicate_all(page, &[id])?
            .pop()
            .map(|(_, copy)| copy)
            .ok_or_else(missing_layer)
    }

    /// Copies of layers of a page, none held by another, each with the layer it is ready to
    /// stand after: in the same place in its parent, or beside those copied from the page
    /// itself, and in a grid in the first cell left empty. The copy of a main component is an
    /// instance of it, but for a variant, whose copy is another. None is made where one cannot
    /// be.
    ///
    /// # Errors
    /// Why a layer cannot be copied.
    pub fn duplicate_all(
        &mut self,
        page: usize,
        ids: &[u32],
    ) -> Result<Vec<(u32, Layer)>, Refusal> {
        let failed = |error: &dyn std::fmt::Display| Refusal::Failed(error.to_string());
        let shown = self.pages.get(page).ok_or_else(missing_layer)?;
        for &id in ids {
            if shown.layer(id).ok_or_else(missing_layer)?.in_instance {
                return Err(Refusal::InsideInstance);
            }
        }
        // Layers an undo brought back since a save are copied from the file too, and instances
        // of components read them as they are now.
        self.ready_components().map_err(|error| failed(&error))?;
        let shown = &self.pages[page];
        let index = &self.fig.index;
        // Copies of layers of the page itself stand together, right of all they copy.
        let apart = apart(shown, ids);
        let mut taken = Vec::new();
        let mut copies = Vec::with_capacity(ids.len());
        for &id in ids {
            let source = shown.layer(id).ok_or_else(missing_layer)?;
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
                if let (Some(stack), Some(cell)) = (parent.stack.as_deref(), copy.place.cell)
                    && let Some([row, column]) = free_cell(parent, stack, &taken)
                {
                    taken.push([parent.id.into(), row, column]);
                    copy.place.cell = Some(Cell {
                        row,
                        column,
                        ..cell
                    });
                }
            } else {
                copy.transform.tx += apart;
            }
            let variant = index
                .find(index.records[record].parent)
                .is_some_and(|set| index.records[set].flags.contains(RecordFlags::STATE_GROUP));
            copies.push((id, record, source.kind == "Symbol" && !variant, copy));
        }
        let mut guids = Vec::with_capacity(copies.len());
        for &(_, record, instanced, ref copy) in &copies {
            guids.push(if instanced {
                let parent = self.fig.index.records[record].parent;
                let parent = self
                    .fig
                    .index
                    .find(parent)
                    .ok_or(Refusal::Failed("the file has no such layer".into()))?;
                let position = self.after(record);
                let guid = self
                    .add_instance_record(parent, &position, record, [0.0, 0.0])
                    .map_err(|error| failed(&error))?;
                HashMap::from([(copy.guid, guid)])
            } else {
                self.copy_records(record).map_err(|error| failed(&error))?
            });
        }
        let canvas = self.pages[page].guid;
        let ids = self.pages[page]
            .ids_mut()
            .ok_or(Refusal::Failed("the page is not read".into()))?;
        let (read, _) = read_layers(&self.fig, &mut self.images, canvas, ids, &mut self.next_id)
            .map_err(|error| failed(&error))?
            .ok_or(Refusal::Failed("the page cannot be read".into()))?;
        copies
            .into_iter()
            .zip(guids)
            .map(|((id, _, instanced, mut copy), guids)| {
                let root = guids[&copy.guid];
                read.iter()
                    .find_map(|layer| placed(layer, root))
                    .and_then(|read| {
                        if instanced {
                            copy = instance_at(read, &copy);
                            return Some(());
                        }
                        take_ids(&mut copy, read, &guids)
                    })
                    .ok_or(Refusal::Failed("the copy cannot be read back".into()))?;
                Ok((id, copy))
            })
            .collect()
    }
}

fn missing_layer() -> Refusal {
    Refusal::Failed("there is no such layer".into())
}

/// How far right the copies of the layers of `ids` that the page itself holds stand from them.
fn apart(page: &Page, ids: &[u32]) -> f64 {
    let (left, right) = ids
        .iter()
        .filter_map(|&id| page.layers.iter().find(|layer| layer.id == id))
        .fold((f64::MAX, f64::MIN), |(left, right), layer| {
            let at = layer.transform.tx;
            (left.min(at), right.max(at + layer.size[0]))
        });
    (right - left).max(0.0) + APART
}

/// An instance as it is read, standing where the copy of its component would.
pub(crate) fn instance_at(read: &Layer, copy: &Layer) -> Layer {
    let mut instance = read.clone();
    instance.transform = copy.transform;
    instance.place = copy.place;
    instance
}

/// The layer of this GUID, outside instances.
pub(crate) fn placed(layer: &Layer, guid: u64) -> Option<&Layer> {
    if layer.guid == guid && !layer.in_instance {
        return Some(layer);
    }
    layer.children.iter().find_map(|child| placed(child, guid))
}

/// Gives a layer and those it holds the ids and GUIDs of their copies as the file reads them.
/// None where one has no copy.
pub(crate) fn take_ids(layer: &mut Layer, read: &Layer, guids: &HashMap<u64, u64>) -> Option<()> {
    layer.id = read.id;
    layer.guid = read.guid;
    layer.scales.clone_from(&read.scales);
    layer.props.clone_from(&read.props);
    layer.bindings.clone_from(&read.bindings);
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

/// The first cell of a grid, row by row, that no child of its flow covers and no copy has
/// `claimed`, as the grid's id and the cell's row and column.
pub(crate) fn free_cell(grid: &Layer, stack: &Stack, claimed: &[[u64; 3]]) -> Option<[u64; 2]> {
    free_cells(grid, stack).find(|&[row, column]| !claimed.contains(&[grid.id.into(), row, column]))
}

/// The cells of a grid that no child of its flow covers, row by row, as their row and column.
pub(crate) fn free_cells<'g>(
    grid: &'g Layer,
    stack: &'g Stack,
) -> impl Iterator<Item = [u64; 2]> + 'g {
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
    stack.rows.iter().enumerate().flat_map(move |(row, over)| {
        let taken = taken.clone();
        stack
            .columns
            .iter()
            .enumerate()
            .filter(move |&(column, _)| {
                !taken.iter().any(|&[top, left, tall, wide]| {
                    (top..top + tall.max(1)).contains(&row)
                        && (left..left + wide.max(1)).contains(&column)
                })
            })
            .map(move |(_, along)| [over.id, along.id])
    })
}

#[cfg(test)]
mod tests;
