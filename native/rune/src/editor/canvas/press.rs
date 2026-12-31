//! What a press on the canvas takes hold of, and what it selects.

use open_pencil_native_model::view::{click_target, drags_selection, hit_near, marquee, outermost};
use rune::{Mods, Tx};

use super::{Click, Held};
use crate::editor::{Editor, layers};

/// How near a line, in window points, the pointer is on it.
const LINE_REACH: f64 = 5.0;

impl Editor {
    /// What a press at a canvas point takes hold of, and what it selects if it stays put.
    ///
    /// The selection is taken from anywhere inside one of its layers, so that one covered by its
    /// own content still moves. Off every layer, or on the bare part of a frame of the page that
    /// is not selected, a drag draws a box that selects. Elsewhere a press selects what is under
    /// the pointer and takes that; with `Shift` it adds it to the selection, or takes it out.
    pub(super) fn press(&mut self, pointer: [f32; 2], tx: &mut Tx) -> (Held, Option<Click>) {
        let point = self.view.to_page(pointer);
        let mods = tx.mods();
        let shift = mods.shift;
        let (hit, target) = self.aim(point, mods);
        let Some(page) = self.current_page() else {
            return (Held::Nothing, None);
        };
        let inside = self
            .selection
            .iter()
            .any(|&selected| drags_selection(page, selected, hit, point));
        if inside && !shift {
            let click = target.filter(|&target| self.selection != [target]);
            return (
                Held::Layers,
                click.map(|target| Click::Select(Some(target))),
            );
        }
        let bare = hit.is_none_or(|hit| {
            !self.selection.contains(&hit)
                && page.layers.iter().any(|layer| {
                    layer.id == hit && !layer.fits_children && !layer.children.is_empty()
                })
        });
        if bare {
            let kept = if shift {
                self.selection.clone()
            } else {
                self.pick(None, tx);
                Vec::new()
            };
            let click = match (shift, target) {
                (true, target) => target.map(Click::Toggle),
                (false, target) => Some(Click::Select(target)),
            };
            let held = Held::Box {
                from: point,
                to: point,
                within: hit,
                kept,
            };
            (held, click)
        } else if let Some(target) = target.filter(|_| shift) {
            self.toggle(target, tx);
            let held = if self.selection.contains(&target) {
                Held::Layers
            } else {
                Held::Nothing
            };
            (held, None)
        } else {
            self.pick(target, tx);
            (Held::Layers, None)
        }
    }

    /// What is on top at a page point, and what a click there selects: that layer with the
    /// command key, or else what its level gives.
    pub(crate) fn aim(&self, point: [f64; 2], mods: Mods) -> (Option<u32>, Option<u32>) {
        let Some(page) = self.current_page() else {
            return (None, None);
        };
        let hit = hit_near(page, point, self.reach());
        let target = hit.map(|hit| {
            if mods.cmd || mods.ctrl {
                hit
            } else {
                click_target(page, hit, &self.selection)
            }
        });
        (hit, target)
    }

    /// How near a line a point is on it, in page units.
    fn reach(&self) -> f64 {
        LINE_REACH / f64::from(self.view.zoom)
    }

    /// What is on top at a canvas point.
    pub(super) fn hit(&self, pointer: [f32; 2]) -> Option<u32> {
        let point = self.view.to_page(pointer);
        hit_near(self.current_page()?, point, self.reach())
    }

    /// Selects a layer from the canvas, and shows it in the tree.
    pub(super) fn pick(&mut self, id: Option<u32>, tx: &mut Tx) {
        self.select(id);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Takes the selected layer that is `id` or holds it out of the selection, or else adds `id`
    /// to it, in place of what it holds.
    pub(super) fn toggle(&mut self, id: u32, tx: &mut Tx) {
        let Some(page) = self.current_page() else {
            return;
        };
        let holds = |holder: u32, id: u32| {
            page.layer(holder)
                .is_some_and(|layer| layer.find(id).is_some())
        };
        let mut selection = self.selection.clone();
        if let Some(at) = selection.iter().position(|&held| holds(held, id)) {
            selection.remove(at);
        } else {
            selection.retain(|&held| !holds(id, held));
            selection.push(id);
        }
        self.choose(selection);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Selects what a box between two page points crosses, besides `kept`.
    pub(super) fn take_within(
        &mut self,
        from: [f64; 2],
        to: [f64; 2],
        within: Option<u32>,
        kept: &[u32],
        tx: &mut Tx,
    ) {
        let Some(page) = self.current_page() else {
            return;
        };
        let area = [
            from[0].min(to[0]),
            from[1].min(to[1]),
            from[0].max(to[0]),
            from[1].max(to[1]),
        ];
        let mut ids = kept.to_vec();
        ids.extend(marquee(page, area, within));
        let ids = outermost(page, &ids);
        if ids != self.selection {
            self.choose(ids);
            layers::follow(&mut self.tree, &self.selection, tx);
        }
    }
}
