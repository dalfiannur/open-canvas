//! Copying layers and pasting them: what they are when copied, edits and all, to be added later
//! wherever it is asked, whatever becomes of the layers they came from.

use std::collections::{HashMap, HashSet};

use open_pencil_fig::index::{Index, RecordFlags, RecordId};

use crate::{
    document::{Affine, Document, Layer, Page, read_layers},
    duplicate::{free_cells, instance_at, placed, take_ids},
    history::History,
    layout::{Cell, Direction},
    remove::{Refusal, placed_by, records_of, records_under},
    save::{Records, order_between},
    view::corners,
};

/// Layers copied from a page.
#[derive(Debug, Clone)]
pub struct Clip {
    /// The bottom one first.
    layers: Vec<Clipped>,
}

#[derive(Debug, Clone)]
struct Clipped {
    layer: Layer,
    /// From the layer's space to the page's.
    world: Affine,
    records: Records,
    /// The components it places, directly or through another.
    places: HashSet<u64>,
    component: bool,
    /// Whether it is a variant of a component set, whose copy is another variant.
    variant: bool,
}

impl Clip {
    #[must_use]
    pub fn len(&self) -> usize {
        self.layers.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.layers.is_empty()
    }

    /// Whether the layer `id` is one of those copied.
    #[must_use]
    pub fn holds(&self, id: u32) -> bool {
        self.layers.iter().any(|clipped| clipped.layer.id == id)
    }

    /// The box around the layers on the page they were copied from, `[left, top, right, bottom]`.
    #[must_use]
    pub fn bounds(&self) -> [f64; 4] {
        let mut found = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
        for clipped in &self.layers {
            for (x, y) in corners(&clipped.layer, &clipped.world) {
                found = [
                    found[0].min(x),
                    found[1].min(y),
                    found[2].max(x),
                    found[3].max(y),
                ];
            }
        }
        found
    }
}

impl Document {
    /// Layers of a page, none held by another, as they are now.
    ///
    /// # Errors
    /// Why one cannot be copied.
    pub fn copy(&mut self, page: usize, ids: &[u32]) -> Result<Clip, Refusal> {
        let failed = |error: &dyn std::fmt::Display| Refusal::Failed(error.to_string());
        // Layers an undo brought back since a save are copied from the file too.
        self.restore_file().map_err(|error| failed(&error))?;
        let shown = self.pages.get(page).ok_or_else(missing_layer)?;
        let index = &self.fig.index;
        let mut layers = Vec::with_capacity(ids.len());
        for id in in_order(shown, ids) {
            let (layer, world) = shown.with_world(id).ok_or_else(missing_layer)?;
            if layer.in_instance {
                return Err(Refusal::InsideInstance);
            }
            let record = index
                .find(layer.guid)
                .ok_or(Refusal::Failed("the file has no such layer".into()))?;
            let under = records_under(index, record);
            if under.iter().any(|&record| {
                index.records[record]
                    .flags
                    .contains(RecordFlags::SLOT_CONTENT)
            }) {
                return Err(Refusal::SlotContent(layer.name.clone()));
            }
            let own = records_of(index, layer);
            let component = own
                .iter()
                .any(|&record| index.records[record].ty == index.ids.symbol);
            // Only those the file has: what names none, or one it never had, places nothing.
            let places = places_of(index, own);
            layers.push(Clipped {
                layer: layer.clone(),
                world,
                records: self.records(record),
                places,
                component,
                variant: index
                    .find(index.records[record].parent)
                    .is_some_and(|set| index.records[set].flags.contains(RecordFlags::STATE_GROUP)),
            });
        }
        Ok(Clip { layers })
    }

    /// The layers of a clip, ready to be put on top of what `parent` holds, or of the page, each
    /// moved by `shift` on the page from where it was copied. In a grid each takes an empty cell.
    /// [`History::append`] and [`History::insert`] put them there.
    ///
    /// # Errors
    /// Why they cannot go there.
    pub fn paste(
        &mut self,
        page: usize,
        clip: &Clip,
        parent: Option<u32>,
        shift: [f64; 2],
        history: &History,
    ) -> Result<Vec<Layer>, Refusal> {
        let failed = |error: &dyn std::fmt::Display| Refusal::Failed(error.to_string());
        self.ready_components().map_err(|error| failed(&error))?;
        let shown = self.pages.get(page).ok_or_else(missing_layer)?;
        self.takes(shown, clip, parent, history)?;
        let (record, turned, cells) = match parent {
            Some(id) => {
                let (into, turned) = shown.with_world(id).ok_or_else(missing_layer)?;
                let cells: Option<Vec<_>> = into
                    .stack
                    .as_deref()
                    .filter(|stack| stack.direction == Direction::Grid)
                    .map(|stack| free_cells(into, stack).take(clip.len()).collect());
                if cells.as_ref().is_some_and(|free| free.len() < clip.len()) {
                    return Err(Refusal::GridFull(into.name.clone()));
                }
                (self.fig.index.find(into.guid), turned, cells)
            }
            None => (
                self.fig.index.pages.get(page).copied(),
                Affine::IDENTITY,
                None,
            ),
        };
        let record = record.ok_or(Refusal::Failed("the file has no such layer".into()))?;
        let into = turned
            .inverse()
            .ok_or(Refusal::Failed("the parent has no size".into()))?;
        let holder = self.fig.index.records[record].guid;
        let mut top = self.top_position(record);
        let mut guids = Vec::with_capacity(clip.len());
        for clipped in &clip.layers {
            top = order_between(&top);
            guids.push(if let Some(component) = self.instanced(clipped, history) {
                let guid = self
                    .add_instance_record(record, &top, component, [0.0, 0.0])
                    .map_err(|error| failed(&error))?;
                (HashMap::from([(clipped.layer.guid, guid)]), true)
            } else {
                let guids = self
                    .add_copies(&clipped.records, holder, &top)
                    .map_err(|error| failed(&error))?;
                (guids, false)
            });
        }
        let ids = self.pages[page]
            .ids_mut()
            .ok_or(Refusal::Failed("the page is not read".into()))?;
        let (read, _) = read_layers(&self.fig, &mut self.images, page, ids, &mut self.next_id)
            .map_err(|error| failed(&error))?
            .ok_or(Refusal::Failed("the page cannot be read".into()))?;
        clip.layers
            .iter()
            .zip(guids)
            .enumerate()
            .map(|(at, (clipped, (guids, instanced)))| {
                let mut layer = clipped.layer.clone();
                let mut world = clipped.world;
                world.tx += shift[0];
                world.ty += shift[1];
                layer.transform = into.then_after(&world);
                if let Some(&[row, column]) = cells.as_ref().and_then(|free| free.get(at)) {
                    layer.place.absolute = false;
                    layer.place.cell = Some(Cell {
                        row,
                        column,
                        span: [1, 1],
                    });
                }
                let root = guids[&layer.guid];
                read.iter()
                    .find_map(|read| placed(read, root))
                    .and_then(|read| {
                        if instanced {
                            layer = instance_at(read, &layer);
                            return Some(());
                        }
                        take_ids(&mut layer, read, &guids)
                    })
                    .ok_or(Refusal::Failed("the copy cannot be read back".into()))?;
                Ok(layer)
            })
            .collect()
    }

    /// The component a paste of `clipped` is an instance of: the one copied, while the
    /// document still has it. A component that was cut is pasted as itself.
    fn instanced(&self, clipped: &Clipped, history: &History) -> Option<RecordId> {
        (clipped.layer.kind == "Symbol" && !clipped.variant)
            .then(|| self.placeable(clipped.layer.guid, history).ok())
            .flatten()
    }

    /// Whether `parent` can take the layers of a clip.
    fn takes(
        &self,
        page: &Page,
        clip: &Clip,
        parent: Option<u32>,
        history: &History,
    ) -> Result<(), Refusal> {
        let index = &self.fig.index;
        let deleted: HashSet<u64> = history
            .removed()
            .flat_map(|layer| records_of(index, layer))
            .map(|record| index.records[record].guid)
            .collect();
        let mut holder = parent.and_then(|id| page.layer(id));
        if let Some(into) = holder {
            self.keeps_layers(into)?;
            if !matches!(into.kind.as_str(), "Frame" | "Symbol" | "Section") {
                return Err(Refusal::HoldsNothing(into.name.clone()));
            }
        }
        // The components the parent is in.
        let mut holders = HashSet::new();
        let in_section = holder.is_none_or(|into| into.kind == "Section");
        while let Some(layer) = holder {
            if layer.kind == "Symbol" {
                holders.insert(layer.guid);
            }
            holder = page.parent_of(layer.id);
        }
        for clipped in &clip.layers {
            let name = &clipped.layer.name;
            if clipped.layer.kind == "Section" && !in_section {
                return Err(Refusal::SectionInFrame);
            }
            let instanced = self.instanced(clipped, history).is_some();
            if instanced && holders.contains(&clipped.layer.guid) {
                return Err(Refusal::PlacesItself(name.clone()));
            }
            if clipped.component && !instanced && !holders.is_empty() {
                return Err(Refusal::ComponentInComponent(name.clone()));
            }
            if clipped.places.iter().any(|placed| holders.contains(placed)) {
                return Err(Refusal::PlacesItself(name.clone()));
            }
            // Its instances would place nothing.
            if clipped
                .places
                .iter()
                .any(|&placed| index.find(placed).is_none() || deleted.contains(&placed))
            {
                return Err(Refusal::ComponentGone(name.clone()));
            }
        }
        Ok(())
    }
}

/// The components these records place, those of the components they place among them: only
/// those the file has, since what names none, or one it never had, places nothing.
pub(crate) fn places_of(index: &Index, records: Vec<RecordId>) -> HashSet<u64> {
    let mut places = HashSet::new();
    let mut leaving = records;
    while let Some(record) = leaving.pop() {
        for placed in placed_by(index, record) {
            if let Some(found) = index.find(placed)
                && places.insert(placed)
            {
                leaving.extend(records_under(index, found));
            }
        }
    }
    places
}

fn missing_layer() -> Refusal {
    Refusal::Failed("there is no such layer".into())
}

/// The layers of `ids` as the page has them, those under before those over.
#[must_use]
pub fn in_order(page: &Page, ids: &[u32]) -> Vec<u32> {
    fn walk(layers: &[Layer], ids: &[u32], found: &mut Vec<u32>) {
        for layer in layers {
            if ids.contains(&layer.id) {
                found.push(layer.id);
            }
            walk(&layer.children, ids, found);
        }
    }
    let mut found = Vec::with_capacity(ids.len());
    walk(&page.layers, ids, &mut found);
    found
}
