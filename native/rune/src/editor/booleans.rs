//! Boolean operations: combining the selected layers, changing which operation one is, their
//! keys, and the button of the panel's header.

use open_pencil_native_model::{boolean::BooleanOp, history::Property};
use rune::{El, Icon, Key, KeyEvent, Tx};
use rune_kit_core::{MenuItem, Placement};

use super::{
    Editor,
    chrome::{Popup, icon_button, menu::Command},
    icons,
};

/// The key each operation is chosen by with `Alt` and `Shift`, as Figma's.
const KEYS: [(BooleanOp, char); 4] = [
    (BooleanOp::Union, 'u'),
    (BooleanOp::Subtract, 's'),
    (BooleanOp::Intersect, 'i'),
    (BooleanOp::Exclude, 'e'),
];

pub(super) fn picture(op: BooleanOp) -> &'static Icon {
    match op {
        BooleanOp::Union => &icons::UNION,
        BooleanOp::Subtract => &icons::SUBTRACT,
        BooleanOp::Intersect => &icons::INTERSECT,
        BooleanOp::Exclude => &icons::EXCLUDE,
    }
}

impl Editor {
    /// The operation of the one selected layer, where it is a boolean operation that can be
    /// another.
    fn selected_boolean(&self) -> Option<(u32, BooleanOp)> {
        let layer = self.selected_layer()?;
        let op = layer.boolean.filter(|_| !layer.in_instance)?;
        Some((layer.id, op))
    }

    /// Makes the selected boolean operation `op`, or combines the selected layers by it.
    pub(super) fn boolean(&mut self, op: BooleanOp, tx: &mut Tx) {
        if let Some((id, held)) = self.selected_boolean() {
            if held != op {
                self.history.seal();
                if self.record(id, &Property::Operation(op)) {
                    self.history.seal();
                    self.restructure();
                    self.choose(vec![id]);
                }
            }
            return;
        }
        self.gather(tx, |document, page, ids| document.combine(page, ids, op));
    }

    /// The boolean operation a key chooses; false for a key that chooses none.
    pub(super) fn boolean_key(&mut self, event: &KeyEvent, tx: &mut Tx) -> bool {
        let mods = event.mods;
        if self.selection.is_empty() || !mods.alt || !mods.shift || mods.cmd || mods.ctrl {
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
        let letter = letter.to_ascii_lowercase();
        let Some(&(op, _)) = KEYS.iter().find(|&&(_, key)| key == letter) else {
            return false;
        };
        self.boolean(op, tx);
        true
    }

    /// The button of the operations, for several selected layers or one boolean operation.
    pub(super) fn boolean_button(&self, overlays: &mut Vec<El>) -> Option<El> {
        let held = self.selected_boolean().map(|(_, op)| op);
        if held.is_none() && self.selection.len() < 2 {
            return None;
        }
        let trigger = icon_button(
            self,
            picture(held.unwrap_or(BooleanOp::Union)),
            "Boolean groups",
            false,
        );
        let mut menu = self.opened(Popup::Boolean, trigger, Placement::BottomEnd);
        for op in BooleanOp::ALL {
            menu = menu.item(
                MenuItem::new(op.label())
                    .key(format!("boolean-{}", op.label()))
                    .icon(picture(op))
                    .radio(held == Some(op))
                    .on_select_tx(move |editor: &mut Self, tx| {
                        editor.run_command(Command::Boolean(op), tx);
                    }),
            );
        }
        menu = menu.separator().item(
            MenuItem::new("Flatten")
                .key("boolean-Flatten")
                .on_select_tx(|editor: &mut Self, tx| {
                    editor.run_command(Command::Soon("Flattening"), tx);
                }),
        );
        Some(menu.build(&self.menu_kit, overlays))
    }
}
