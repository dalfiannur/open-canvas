//! The arrow keys: they move the selected layers by a unit of the page, or ten with `Shift`, and
//! one that auto layout places by a turn or a cell.

use open_pencil_native_model::{
    history::Property,
    layout::{Direction, flow_of, step_cell, step_index},
};
use rune::{Key, KeyEvent, Tx};

use super::{Editor, canvas::free_to_move, layers};

/// How far `Shift` and an arrow key move, in page units.
const FAR: f64 = 10.0;

/// Which way an arrow key points, across and down.
fn arrow(key: &Key) -> Option<[i8; 2]> {
    match key {
        Key::Left => Some([-1, 0]),
        Key::Right => Some([1, 0]),
        Key::Up => Some([0, -1]),
        Key::Down => Some([0, 1]),
        _ => None,
    }
}

impl Editor {
    /// Takes an arrow key that moves the selection; false for any other key, and with nothing
    /// selected.
    pub(super) fn arrow_key(&mut self, event: &KeyEvent, tx: &mut Tx) -> bool {
        let mods = event.mods;
        match arrow(&event.key) {
            Some(way) if !(self.selection.is_empty() || mods.cmd || mods.ctrl || mods.alt) => {
                self.nudge(way, mods.shift, tx);
                true
            }
            _ => false,
        }
    }

    /// Moves the selection the way an arrow key points. A key held down makes one step of the
    /// history.
    fn nudge(&mut self, way: [i8; 2], far: bool, tx: &mut Tx) {
        if self.drag.is_some() {
            return;
        }
        if !tx.key_repeat() {
            self.history.seal();
            self.nudged = self.history.mark();
        }
        let Some(page) = self.current_page() else {
            return;
        };
        // What auto layout places takes another turn or cell, where it is alone.
        if let Some(id) = self.selected()
            && let Some(stack) = flow_of(page, id)
        {
            let [across, down] = way;
            let turn = match stack.direction {
                Direction::Grid => step_cell(page, id, way).map(Property::Cell),
                Direction::Horizontal if across != 0 => {
                    step_index(page, id, across > 0).map(Property::Order)
                }
                Direction::Vertical if down != 0 => {
                    step_index(page, id, down > 0).map(Property::Order)
                }
                Direction::Horizontal | Direction::Vertical => None,
            };
            if let Some(turn) = turn
                && self.record(id, &turn)
            {
                layers::follow(&mut self.tree, &[id], tx);
            }
        } else {
            let free = free_to_move(page, &self.selection);
            if free.is_empty() && self.selection.len() > 1 {
                self.notice = Some("Layers that auto layout places are moved one at a time".into());
            }
            let [dx, dy] = way.map(|side| f64::from(side) * if far { FAR } else { 1.0 });
            for id in free {
                let moved = self.current_page().and_then(|page| page.moved(id, dx, dy));
                if let Some(position) = moved {
                    self.record(id, &Property::Position(position));
                }
            }
        }
        self.history.join(self.nudged, false);
        self.inspect();
        self.rebuild();
    }
}
