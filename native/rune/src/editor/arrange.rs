//! Arranging the selected layers: aligning and spacing them, by the row of buttons in the panel
//! and Figma's keys, and taking them over and under their siblings with `[` and `]`.

use open_pencil_native_model::{
    align::{Arrangement, Edge, arranged},
    history::Property,
    restack::{Restack, restacked},
};
use rune::{Color, El, Key, KeyEvent, Shape, Tx, canvas, row};
use rune_kit_core::{IconButton, IconButtonVariant};

use super::{Editor, canvas::free_to_move};

/// Every arrangement, with what it is called and the key it takes with `Alt`, and `Shift` where
/// it spaces.
const ARRANGEMENTS: [(Arrangement, &str, char); 8] = [
    (Arrangement::Align(0, Edge::Start), "Align left", 'a'),
    (Arrangement::Align(0, Edge::Middle), "Align center", 'h'),
    (Arrangement::Align(0, Edge::End), "Align right", 'd'),
    (Arrangement::Align(1, Edge::Start), "Align top", 'w'),
    (Arrangement::Align(1, Edge::Middle), "Align middle", 'v'),
    (Arrangement::Align(1, Edge::End), "Align bottom", 's'),
    (Arrangement::Distribute(0), "Distribute horizontally", 'h'),
    (Arrangement::Distribute(1), "Distribute vertically", 'v'),
];

/// The side of an arrangement's picture, in points.
const PICTURE: f32 = 14.0;
const BUTTON: f32 = 26.0;

/// A layer guide and bars as the arrangement leaves them.
fn picture(arrangement: Arrangement, color: Color) -> Shape {
    let (axis, bars): (usize, &[[f32; 4]]) = match arrangement {
        // Along the axis, then across it: a start and a length each.
        Arrangement::Align(axis, Edge::Start) => (
            axis,
            &[
                [1.0, 1.5, 0.0, PICTURE],
                [3.0, 10.0, 2.0, 4.0],
                [3.0, 6.0, 8.0, 4.0],
            ],
        ),
        Arrangement::Align(axis, Edge::Middle) => (
            axis,
            &[
                [6.25, 1.5, 0.0, PICTURE],
                [2.0, 10.0, 2.0, 4.0],
                [4.0, 6.0, 8.0, 4.0],
            ],
        ),
        Arrangement::Align(axis, Edge::End) => (
            axis,
            &[
                [11.5, 1.5, 0.0, PICTURE],
                [1.0, 10.0, 2.0, 4.0],
                [5.0, 6.0, 8.0, 4.0],
            ],
        ),
        Arrangement::Distribute(axis) => (
            axis,
            &[
                [1.0, 1.5, 0.0, PICTURE],
                [11.5, 1.5, 0.0, PICTURE],
                [5.0, 4.0, 3.0, 8.0],
            ],
        ),
    };
    bars.iter()
        .fold(Shape::new(), |shape, &[from, length, across, thick]| {
            let rect = if axis == 0 {
                [from, across, length, thick]
            } else {
                [across, from, thick, length]
            };
            shape.rect(rect, color)
        })
}

impl Editor {
    /// Aligns or spaces the selected layers, as one step of the history.
    pub(super) fn arrange(&mut self, arrangement: Arrangement) {
        let Some(page) = self.current_page() else {
            return;
        };
        let movable = free_to_move(page, &self.selection);
        let spacing = matches!(arrangement, Arrangement::Distribute(_));
        if movable.is_empty() || spacing && movable.len() < self.selection.len() {
            self.notice = Some("Layers that auto layout places cannot be aligned".into());
            return;
        }
        let moves = arranged(page, &self.selection, &movable, arrangement);
        self.history.seal();
        let mark = self.history.mark();
        for (id, [dx, dy]) in moves {
            let moved = self.current_page().and_then(|page| page.moved(id, dx, dy));
            if let Some(position) = moved {
                self.record(id, &Property::Position(position));
            }
        }
        self.history.join(mark, false);
        self.history.seal();
        self.inspect();
        self.rebuild();
    }

    /// Moves the selected layers among their siblings, as one step of the history.
    fn restack(&mut self, to: Restack) {
        let Some(page) = self.current_page() else {
            return;
        };
        let movable = self
            .selection
            .iter()
            .any(|&id| page.layer(id).is_some_and(|layer| !layer.in_instance));
        if !movable {
            self.notice = Some("Layers inside instances keep their order".into());
            return;
        }
        let turns = restacked(page, &self.selection, to);
        self.history.seal();
        let mark = self.history.mark();
        for (id, turn) in turns {
            self.record(id, &Property::Order(turn));
        }
        self.history.join(mark, false);
        self.history.seal();
        self.inspect();
        self.rebuild();
    }

    /// Takes `[` and `]`, to the back and front, or with `Ctrl` one sibling that way; false for
    /// any other key, and with nothing selected.
    pub(super) fn restack_key(&mut self, event: &KeyEvent) -> bool {
        let to = match &event.key {
            Key::Text(key) if key == "]" => Restack::Front,
            Key::Text(key) if key == "[" => Restack::Back,
            Key::Command(']') => Restack::Forward,
            Key::Command('[') => Restack::Backward,
            _ => return false,
        };
        if self.selection.is_empty() || event.mods.alt {
            return false;
        }
        self.restack(to);
        true
    }

    /// Takes the key of an arrangement; false for any other, and with nothing selected.
    pub(super) fn arrange_key(&mut self, event: &KeyEvent, tx: &mut Tx) -> bool {
        let mods = event.mods;
        if self.selection.is_empty() || !mods.alt || mods.cmd || mods.ctrl {
            return false;
        }
        // The key where it sits, as Alt changes what some layouts type.
        let typed = match &event.key {
            Key::Text(text) => text.chars().next(),
            _ => None,
        };
        let Some(letter) = tx.key_base().or(typed) else {
            return false;
        };
        let found = ARRANGEMENTS.iter().find(|&&(arrangement, _, key)| {
            key == letter.to_ascii_lowercase()
                && matches!(arrangement, Arrangement::Distribute(_)) == mods.shift
        });
        if let Some(&(arrangement, ..)) = found {
            self.arrange(arrangement);
        }
        found.is_some()
    }

    /// The row of arrangement buttons, greyed where the selection has too few layers for one.
    pub(super) fn arrange_bar(&self) -> El {
        let selected = self.selection.len();
        // One alone aligns to what holds it, which a layer of the page does not have.
        let held = selected > 1
            || self
                .current_page()
                .zip(self.selected())
                .is_some_and(|(page, id)| page.parent_of(id).is_some());
        ARRANGEMENTS
            .iter()
            .fold(row().w_full(), |bar, &(arrangement, name, key)| {
                let (enabled, keys) = match arrangement {
                    Arrangement::Align(..) => (held, "Alt"),
                    Arrangement::Distribute(_) => (selected > 2, "Alt+Shift"),
                };
                let button = IconButton::from_el_with(move |color| {
                    canvas(picture(arrangement, color)).size(PICTURE, PICTURE)
                })
                .variant(IconButtonVariant::Ghost)
                .label(name)
                .help(format!("{name}  {keys}+{}", key.to_ascii_uppercase()))
                .side(BUTTON)
                .disabled(!enabled)
                .on_press(move |editor: &mut Self| editor.arrange(arrangement));
                bar.child(button.build(&self.kit).key(name))
            })
    }
}
