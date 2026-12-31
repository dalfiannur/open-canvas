//! Arranging the selected layers: aligning and spacing them, by the row of buttons in the panel
//! and Figma's keys, and taking them over and under their siblings with `[` and `]`.

use open_pencil_native_model::{
    align::{Arrangement, Edge, arranged},
    history::Property,
    restack::{Restack, restacked},
};
use rune::{El, Icon, Key, KeyEvent, Tx, icon, row};
use rune_kit_core::Placement;

use super::{
    Editor,
    canvas::free_to_move,
    chrome::{Popup, icon_button, menu::Command},
    icons,
    inspector::{GAP, HALF},
};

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

fn picture(arrangement: Arrangement) -> &'static Icon {
    match arrangement {
        Arrangement::Align(0, Edge::Start) => &icons::ALIGN_LEFT,
        Arrangement::Align(0, Edge::Middle) => &icons::ALIGN_CENTER,
        Arrangement::Align(0, Edge::End) => &icons::ALIGN_RIGHT,
        Arrangement::Align(_, Edge::Start) => &icons::ALIGN_TOP,
        Arrangement::Align(_, Edge::Middle) => &icons::ALIGN_MIDDLE,
        Arrangement::Align(..) | Arrangement::Distribute(_) => &icons::ALIGN_BOTTOM,
    }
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
    pub(super) fn restack(&mut self, to: Restack) {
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
    /// Figma's two boxes of alignment buttons, and the menu that spaces the layers.
    pub(super) fn arrange_bar(&self) -> El {
        let t = self.tokens();
        let selected = self.selection.len();
        // One alone aligns to what holds it, which a layer of the page does not have.
        let held = selected > 1
            || self
                .current_page()
                .zip(self.selected())
                .is_some_and(|(page, id)| page.parent_of(id).is_some());
        let button = |(arrangement, name, key): (Arrangement, &'static str, char)| {
            let glyph = picture(arrangement);
            let mut button = row()
                .key(name)
                .grow(1.0)
                .h_full()
                .radius(5.0)
                .center()
                .label(name)
                .help(format!("{name}  Alt+{}", key.to_ascii_uppercase()))
                .child(icon(glyph, 16.0).color(if held { t.text } else { t.faint }));
            if held {
                button = button
                    .hover(t.hover)
                    .on_press(move |editor: &mut Self| editor.arrange(arrangement));
            }
            button
        };
        let boxed = |of: &[(Arrangement, &'static str, char)]| {
            row()
                .w(HALF)
                .h(24.0)
                .radius(5.0)
                .fill(t.field)
                .children(of.iter().copied().map(button))
        };
        row()
            .key("arrange")
            .gap(GAP)
            .child(boxed(&ARRANGEMENTS[..3]))
            .child(boxed(&ARRANGEMENTS[3..6]))
    }

    /// The menu that spaces three or more selected layers evenly.
    pub(super) fn distribute_menu(&self, overlays: &mut Vec<El>) -> El {
        let more = icon_button(self, &icons::MORE, "Distribute", self.selection.len() > 2);
        let items = [
            (
                (
                    "Distribute horizontally",
                    "Alt+Shift+H",
                    Command::Arrange(Arrangement::Distribute(0)),
                ),
                None,
            ),
            (
                (
                    "Distribute vertically",
                    "Alt+Shift+V",
                    Command::Arrange(Arrangement::Distribute(1)),
                ),
                None,
            ),
            (("Tidy up", "", Command::Soon("Tidying up")), None),
        ];
        self.dropdown(
            Popup::Distribute,
            more,
            &items,
            Placement::BottomEnd,
            overlays,
        )
    }
}
