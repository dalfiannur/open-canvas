//! What the pointer shows where it rests on the canvas: a handle's cursor, or the layer a click
//! would select.

use rune::{Cursor, Mods, Shape, Tx};

use super::{
    Editor,
    canvas::{boxed, outline},
    turning::turn_cursor,
};

/// Thicker than the selection's, to tell the two apart.
const HOVER_WIDTH: f32 = 2.5;

impl Editor {
    pub(super) fn hover(&mut self, pointer: [f32; 2], tx: &mut Tx) {
        // A handle being dragged keeps its cursor.
        if self.drag.is_some() || self.hand {
            tx.live_only();
            return;
        }
        let handle = self
            .handle_cursor(pointer)
            .or_else(|| self.spin_at(pointer).map(|_| turn_cursor()));
        let cursor = if self.tool.is_some() {
            Cursor::Crosshair
        } else {
            handle.unwrap_or(Cursor::Default)
        };
        let hovered = self.under(pointer, tx.mods());
        if hovered != self.hovered {
            self.hovered = hovered;
            self.outline_hovered();
        }
        // The outline is painted live; only the cursor is part of the view.
        if cursor == self.cursor {
            tx.live_only();
        } else {
            self.cursor = cursor;
        }
    }

    /// Draws the box around the hovered layer again, or takes it away.
    pub(super) fn outline_hovered(&self) {
        let pointed = self.hovered.filter(|id| {
            self.drag.is_none()
                && self.tool.is_none()
                && !self.space
                && !self.selection.contains(id)
        });
        let on_canvas = self.view.transform([0.0, 0.0]);
        let found = self
            .current_page()
            .zip(pointed)
            .and_then(|(page, id)| boxed(page, &on_canvas, id));
        self.hover_outline
            .set(found.map_or_else(Shape::new, |(_, points)| {
                outline(Shape::new(), points, HOVER_WIDTH)
            }));
    }

    /// The layer a click at a canvas point would select; none where a press does something
    /// else: on a handle, with a tool, or panning.
    pub(super) fn under(&self, pointer: [f32; 2], mods: Mods) -> Option<u32> {
        if self.tool.is_some()
            || self.space
            || self.handle_cursor(pointer).is_some()
            || self.spin_at(pointer).is_some()
        {
            return None;
        }
        self.aim(self.view.to_page(pointer), mods).1
    }
}
