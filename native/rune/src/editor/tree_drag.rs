//! Dragging rows of the layer tree: onto a row to go into its layer, or between rows to take a
//! turn among their siblings.

use open_pencil_native_model::document::Layer;
use rune::{Color, DragPayload, El, PayloadHover, PayloadHoverPhase, PointerEvent, Tx, el};

use super::{Editor, canvas::SELECTION, layers};
use crate::scene::TextMeasure;

/// The row being dragged, by its layer.
#[derive(Debug, Clone, Copy)]
pub(super) struct Dragged(pub(super) u32);

/// Where on a row a drag would drop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Zone {
    /// Over the row's layer, among its siblings.
    Above,
    /// On top of what the row's layer holds.
    Into,
    /// Under the row's layer, among its siblings.
    Below,
}

/// A row as a place to drop on, marked while a drag is over it, and named by a tag at the pointer
/// while it is dragged: a copy of the row would cover the one it goes to.
pub(super) fn row(editor: &Editor, id: u32, name: &str, row: El) -> El {
    let carried = if editor.selection.contains(&id) {
        editor.selection.len()
    } else {
        1
    };
    let tag = if carried > 1 {
        format!("{carried} layers")
    } else {
        name.to_owned()
    };
    let mut row = row
        .drag_preview_label(tag)
        .accepts_payload(|_: &Editor, payload| payload.downcast_ref::<Dragged>().is_some())
        .on_payload_hover(move |editor: &mut Editor, hover, _| editor.hover_row(id, hover))
        .on_payload_drop(move |editor: &mut Editor, payload, point, tx| {
            editor.drop_on(id, payload, point, tx);
        });
    if let Some((_, zone, height)) = editor.dropping.filter(|&(over, ..)| over == id) {
        let line = el().fill(SELECTION).w_full().h(2.0);
        row = row.child(match zone {
            Zone::Above => line.absolute(0.0, 0.0),
            Zone::Below => line.absolute(0.0, height - 2.0),
            // A wash over the whole row, which its name shows through.
            Zone::Into => el()
                .fill(Color {
                    a: 0.35,
                    ..SELECTION
                })
                .absolute(0.0, 0.0)
                .w_full()
                .h(height),
        });
    }
    row
}

impl Editor {
    fn zone(&self, id: u32, point: PointerEvent) -> Zone {
        let share = point.y / point.h.max(1.0);
        let key = id.to_string();
        let holds = self.tree.get(&key).is_some_and(layers::Node::holds);
        if !holds {
            return if share < 0.5 {
                Zone::Above
            } else {
                Zone::Below
            };
        }
        // Under an open row its own layers follow, so the gap there leads into it.
        let open = self.tree.is_expanded(&key) && self.tree.has_children(&key);
        if share < 0.25 {
            Zone::Above
        } else if share > 0.75 && !open {
            Zone::Below
        } else {
            Zone::Into
        }
    }

    fn hover_row(&mut self, id: u32, hover: &PayloadHover) {
        match hover.point() {
            Some(point) if hover.phase() != PayloadHoverPhase::Leave => {
                self.dropping = Some((id, self.zone(id, point), point.h));
            }
            _ => {
                if self.dropping.is_some_and(|(over, ..)| over == id) {
                    self.dropping = None;
                }
            }
        }
    }

    /// The layers a drag of the row of `id` carries, in the order the page has them: the
    /// selection where the row is part of it, or else the row's layer.
    fn carried(&self, id: u32) -> Vec<u32> {
        fn walk(layers: &[Layer], wanted: &[u32], found: &mut Vec<u32>) {
            for layer in layers {
                if wanted.contains(&layer.id) {
                    found.push(layer.id);
                }
                walk(&layer.children, wanted, found);
            }
        }
        let wanted = if self.selection.contains(&id) {
            self.selection.clone()
        } else {
            vec![id]
        };
        let mut found = Vec::with_capacity(wanted.len());
        if let Some(page) = self.current_page() {
            walk(&page.layers, &wanted, &mut found);
        }
        found
    }

    /// The parent the carried layers go into when dropped on the row of `target`, and the
    /// sibling they go under, none for the top. None on themselves or on what they hold.
    fn destination(
        &self,
        target: u32,
        zone: Zone,
        carried: &[u32],
    ) -> Option<(Option<u32>, Option<u32>)> {
        let page = self.current_page()?;
        let own = carried.iter().any(|&id| {
            page.layer(id)
                .is_some_and(|layer| layer.find(target).is_some())
        });
        if own {
            return None;
        }
        if zone == Zone::Into {
            return Some((Some(target), None));
        }
        let parent = page.parent_of(target);
        let siblings = parent.map_or(&page.layers, |parent| &parent.children);
        let at = siblings.iter().position(|layer| layer.id == target)?;
        // The tree lists the topmost first, so above a row is after its layer.
        let from = if zone == Zone::Below { at } else { at + 1 };
        let before = siblings[from..]
            .iter()
            .find(|layer| !carried.contains(&layer.id))
            .map(|layer| layer.id);
        Some((parent.map(|parent| parent.id), before))
    }

    /// Moves what a drag carries to where it was dropped, as one step, or says why it cannot.
    fn drop_on(&mut self, target: u32, payload: &DragPayload, point: PointerEvent, tx: &mut Tx) {
        self.dropping = None;
        let Some(&Dragged(id)) = payload.downcast_ref() else {
            return;
        };
        let carried = self.carried(id);
        let zone = self.zone(target, point);
        let Some((parent, before)) = self.destination(target, zone, &carried) else {
            return;
        };
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return;
        };
        if let Err(refusal) = document.movable(self.page, &carried, parent) {
            self.notice = Some(refusal.to_string());
            return;
        }
        self.history.seal();
        let mark = self.history.mark();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        for &id in &carried {
            self.history.relocate(
                &mut document.pages,
                self.page,
                id,
                parent,
                before,
                &mut measure,
            );
        }
        if self.history.mark() > mark {
            self.history.join(mark, false);
            self.restructure();
            self.choose(carried);
            layers::follow(&mut self.tree, &self.selection, tx);
        }
    }
}
