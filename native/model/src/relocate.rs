//! Moving a layer to another place among its siblings or into another parent, where it keeps its
//! place on the page.

use std::{collections::HashSet, mem::swap};

use open_pencil_fig::index::{RecordFlags, RecordId};

use crate::{
    document::{Affine, Document, Layer, Page, children_mut, siblings_mut},
    duplicate::free_cells,
    layout::{Cell, Direction},
    remove::{Refusal, placed_by, records_of, records_under},
};

/// Where a layer stands: in its parent, or the page, at a turn among its siblings, placed as the
/// parent has it, and in a cell of a grid.
#[derive(Debug, Clone, PartialEq)]
pub struct Move {
    pub(crate) parent: Option<u32>,
    pub(crate) at: usize,
    pub(crate) transform: Affine,
    pub(crate) cell: Option<Cell>,
}

impl Move {
    /// Exchanges where the layer `id` of a page stands with this. False, changing nothing, where
    /// there is no such layer or parent.
    pub(crate) fn swap(&mut self, page: &mut Page, id: u32) -> bool {
        let parent = page.parent_of(id).map(|parent| parent.id);
        // A layer does not go into what it holds.
        if self.parent.is_some_and(|into| {
            page.layer(id)
                .is_none_or(|layer| layer.find(into).is_some())
        }) {
            return false;
        }
        let Some((siblings, at)) = siblings_mut(&mut page.layers, id) else {
            return false;
        };
        let mut layer = siblings.remove(at);
        swap(&mut layer.transform, &mut self.transform);
        swap(&mut layer.place.cell, &mut self.cell);
        let Some(into) = children_mut(page, self.parent) else {
            return false;
        };
        into.insert(self.at.min(into.len()), layer);
        self.parent = parent;
        self.at = at;
        true
    }
}

impl Document {
    /// Whether layers of a page, none held by another, can all be put into `parent`, or the
    /// page itself.
    ///
    /// # Errors
    /// Why one cannot.
    pub fn movable(&self, page: usize, ids: &[u32], parent: Option<u32>) -> Result<(), Refusal> {
        let missing = || Refusal::Failed("there is no such layer".into());
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let into = match parent {
            Some(id) => {
                let into = shown.layer(id).ok_or_else(missing)?;
                if into.in_instance || into.kind == "Instance" {
                    return Err(Refusal::InsideInstance);
                }
                if !matches!(into.kind.as_str(), "Frame" | "Symbol" | "Section") {
                    return Err(Refusal::HoldsNothing(into.name.clone()));
                }
                Some(into)
            }
            None => None,
        };
        // The parent and what holds it, innermost first.
        let mut chain = Vec::new();
        let mut holder = into;
        while let Some(layer) = holder {
            chain.push(layer);
            holder = shown.parent_of(layer.id);
        }
        let mut entering = 0;
        for &id in ids {
            let layer = shown.layer(id).ok_or_else(missing)?;
            if layer.in_instance {
                return Err(Refusal::InsideInstance);
            }
            if chain.iter().any(|holder| holder.id == id) {
                return Err(Refusal::IntoItself);
            }
            let from = shown.parent_of(id);
            if from.map(|from| from.id) == parent {
                continue;
            }
            entering += 1;
            for side in [from, into].into_iter().flatten() {
                self.keeps_layers(side)?;
            }
            if layer.kind == "Section" && into.is_some_and(|into| into.kind != "Section") {
                return Err(Refusal::SectionInFrame);
            }
            self.places_no_holder(layer, &chain)?;
        }
        if let Some(into) = into
            && let Some(stack) = into.stack.as_deref()
            && stack.direction == Direction::Grid
            && free_cells(into, stack).take(entering).count() < entering
        {
            return Err(Refusal::GridFull(into.name.clone()));
        }
        Ok(())
    }

    /// Refuses a parent whose layers cannot change.
    pub(crate) fn keeps_layers(&self, layer: &Layer) -> Result<(), Refusal> {
        if layer.in_instance || layer.kind == "Instance" {
            Err(Refusal::InsideInstance)
        } else if layer.kind == "BooleanOperation" {
            Err(Refusal::BooleanOperation(layer.name.clone()))
        } else if self.variants(layer) {
            Err(Refusal::ComponentSet(layer.name.clone()))
        } else {
            Ok(())
        }
    }

    /// Whether a layer is a component set, whose variants its components are.
    fn variants(&self, layer: &Layer) -> bool {
        self.fig.index.find(layer.guid).is_some_and(|record| {
            self.fig.index.records[record]
                .flags
                .contains(RecordFlags::STATE_GROUP)
        })
    }

    /// Refuses a layer whose components cannot go into `chain`: a component into a component,
    /// and a layer into a component it places, directly or through another.
    fn places_no_holder(&self, layer: &Layer, chain: &[&Layer]) -> Result<(), Refusal> {
        let holders: HashSet<u64> = chain
            .iter()
            .filter(|holder| holder.kind == "Symbol")
            .map(|holder| holder.guid)
            .collect();
        if holders.is_empty() {
            return Ok(());
        }
        let index = &self.fig.index;
        let mut leaving: Vec<RecordId> = records_of(index, layer);
        if leaving
            .iter()
            .any(|&record| index.records[record].ty == index.ids.symbol)
        {
            return Err(Refusal::ComponentInComponent(layer.name.clone()));
        }
        let mut seen = HashSet::new();
        while let Some(record) = leaving.pop() {
            for component in placed_by(index, record) {
                if holders.contains(&component) {
                    return Err(Refusal::PlacesItself(layer.name.clone()));
                }
                if seen.insert(component)
                    && let Some(component) = index.find(component)
                {
                    leaving.extend(records_under(index, component));
                }
            }
        }
        Ok(())
    }
}
