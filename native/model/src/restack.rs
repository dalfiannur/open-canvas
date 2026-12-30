//! Bringing layers forward and sending them back among their siblings.

use crate::document::{Layer, Page};

/// Where among its siblings a layer is taken: the last lies over the others.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Restack {
    /// Past the next sibling over it.
    Forward,
    /// Past the next sibling under it.
    Backward,
    Front,
    Back,
}

/// The turns to give, one after another, so that the layers of `selection` move as `to` says,
/// each among its own siblings and keeping their order among themselves. A layer inside an
/// instance keeps its turn, and one with nowhere to go gives none.
#[must_use]
pub fn restacked(page: &Page, selection: &[u32], to: Restack) -> Vec<(u32, usize)> {
    let mut done = Vec::new();
    let mut turns = Vec::new();
    for &id in selection {
        if done.contains(&id) || page.layer(id).is_none_or(|layer| layer.in_instance) {
            continue;
        }
        let siblings = page
            .parent_of(id)
            .map_or(&page.layers, |parent| &parent.children);
        let mut order: Vec<u32> = siblings.iter().map(|layer: &Layer| layer.id).collect();
        let held: Vec<u32> = order
            .iter()
            .copied()
            .filter(|id| selection.contains(id))
            .collect();
        done.extend(&held);
        // The one nearest where they go moves first, so that none passes another of them; to the
        // front or back, the farthest does, so that each lands over, or under, the last.
        let from_the_top = matches!(to, Restack::Forward | Restack::Back);
        let each: Vec<u32> = if from_the_top {
            held.iter().rev().copied().collect()
        } else {
            held.clone()
        };
        for id in each {
            let Some(at) = order.iter().position(|&other| other == id) else {
                continue;
            };
            let next = match to {
                Restack::Forward => (at + 1 < order.len()).then(|| at + 1),
                Restack::Backward => at.checked_sub(1),
                Restack::Front => Some(order.len() - 1),
                Restack::Back => Some(0),
            };
            let step = matches!(to, Restack::Forward | Restack::Backward);
            let Some(next) = next.filter(|&next| next != at) else {
                continue;
            };
            // A step does not trade two of the selection.
            if step && held.contains(&order[next]) {
                continue;
            }
            let id = order.remove(at);
            order.insert(next, id);
            turns.push((id, next));
        }
    }
    turns
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page() -> Page {
        Page::for_test((1..=5).map(Layer::for_test).collect())
    }

    /// The order the turns leave the page's layers in.
    fn after(selection: &[u32], to: Restack) -> Vec<u32> {
        let mut order: Vec<u32> = (1..=5).collect();
        for (id, turn) in restacked(&page(), selection, to) {
            let at = order.iter().position(|&other| other == id).unwrap();
            order.remove(at);
            order.insert(turn, id);
        }
        order
    }

    #[test]
    fn one_step_passes_one_sibling_and_stops_at_the_end() {
        assert_eq!(after(&[2], Restack::Forward), [1, 3, 2, 4, 5]);
        assert_eq!(after(&[2], Restack::Backward), [2, 1, 3, 4, 5]);
        assert_eq!(restacked(&page(), &[5], Restack::Forward), []);
        assert_eq!(restacked(&page(), &[1], Restack::Backward), []);
    }

    #[test]
    fn several_keep_their_order_among_themselves() {
        assert_eq!(after(&[4, 2], Restack::Front), [1, 3, 5, 2, 4]);
        assert_eq!(after(&[2, 4], Restack::Back), [2, 4, 1, 3, 5]);
        assert_eq!(after(&[1, 2], Restack::Forward), [3, 1, 2, 4, 5]);
        assert_eq!(after(&[4, 5], Restack::Forward), [1, 2, 3, 4, 5]);
        assert_eq!(after(&[4, 5], Restack::Backward), [1, 2, 4, 5, 3]);
    }

    #[test]
    fn a_layer_of_an_instance_keeps_its_turn() {
        let mut page = page();
        page.layers[0].in_instance = true;
        assert_eq!(restacked(&page, &[1], Restack::Front), []);
    }
}
