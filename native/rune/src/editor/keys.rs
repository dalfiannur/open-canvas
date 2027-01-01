//! The window's keys, as Figma's.

use open_pencil_native_model::{history::History, turn::Turn};
use rune::{Key, KeyEvent, Tx};

use super::{Editor, ZOOM_STEP, create};

impl Editor {
    /// The window's keys that nothing focused has taken.
    pub fn key_down(&mut self, event: &KeyEvent, tx: &mut Tx) -> bool {
        // A field being typed in keeps everything but shortcuts, and a question its answer.
        if self.leaving.is_some() || tx.text_focused() && !matches!(event.key, Key::Command(_)) {
            return false;
        }
        // A field keeps the clipboard for its text, and the brackets.
        if tx.text_focused() && matches!(event.key, Key::Command('c' | 'x' | 'v' | '[' | ']')) {
            return false;
        }
        if self.arrange_key(event, tx) || self.boolean_key(event, tx) || self.restack_key(event) {
            return true;
        }
        match &event.key {
            Key::Command('k' | 'K') if event.mods.alt && event.mods.shift => self.go_to_main(tx),
            Key::Command('k') if event.mods.alt => self.create_component(tx),
            Key::Command('b') if event.mods.alt => self.detach_instances(tx),
            Key::Command('m') if event.mods.alt => self.toggle_mask(tx),
            Key::Command('c') => {
                self.copy();
            }
            Key::Command('x') => self.cut(tx),
            Key::Command('v') => self.paste(tx),
            Key::Command('o') => Self::pick_file(tx),
            Key::Command('s' | 'S') if event.mods.shift => self.save_as(tx),
            Key::Command('s') => self.save(),
            Key::Command('e' | 'E') if event.mods.shift => self.export(tx),
            Key::Command('e') => self.flatten(tx),
            Key::Command('z' | 'Z') if event.mods.shift => self.travel(History::redo, tx),
            Key::Command('d') => self.duplicate(tx),
            Key::Command('g' | 'G') if event.mods.shift => self.ungroup(tx),
            Key::Command('g') if event.mods.alt => self.frame_selection(tx),
            Key::Command('g') => self.group(tx),
            Key::Command('y') => self.travel(History::redo, tx),
            Key::Command('z') => self.travel(History::undo, tx),
            Key::Command('=' | '+') => self.zoom_about_center(ZOOM_STEP),
            Key::Command('-') => self.zoom_about_center(1.0 / ZOOM_STEP),
            Key::Command('0') => self.zoom_to_actual_size(),
            Key::Text(key) if key == " " => self.space = true,
            Key::Text(key) if event.mods.shift && (key == "1" || key == "!") => self.fit(),
            Key::Text(key) if event.mods.shift && key.eq_ignore_ascii_case("h") => {
                self.turn(Turn::FlipHorizontal);
            }
            Key::Text(key) if event.mods.shift && key.eq_ignore_ascii_case("v") => {
                self.turn(Turn::FlipVertical);
            }
            Key::Text(key) if event.mods.shift && key.eq_ignore_ascii_case("g") => {
                self.chrome.grids_hidden ^= true;
            }
            Key::Text(key) if event.mods.shift && key.eq_ignore_ascii_case("a") => {
                self.auto_layout(tx);
            }
            Key::PageDown => self.turn_page(true),
            Key::PageUp => self.turn_page(false),
            Key::Delete | Key::Backspace => self.delete(tx),
            Key::Enter => match self.selected() {
                Some(id) => self.write(id, tx),
                None => return false,
            },
            Key::Escape if self.tool.is_some() || self.hand => self.pick_tool(None),
            Key::Text(key) if key.eq_ignore_ascii_case("h") && !event.mods.shift => {
                self.pick_hand();
            }
            Key::Escape => {
                self.tree.clear_selection();
                self.select(None);
            }
            Key::Text(key) => match create::tool_of(key) {
                Some(tool) => self.pick_tool(tool),
                None => match missing_tool(key) {
                    Some(what) => self.soon(what),
                    None => return false,
                },
            },
            _ => return self.arrow_key(event, tx),
        }
        true
    }

    pub fn key_up(&mut self, event: &KeyEvent, _: &mut Tx) -> bool {
        let released = matches!(&event.key, Key::Text(key) if key == " ");
        if released {
            self.space = false;
        }
        released
    }
}

/// Figma's tool on a key of its own that this window has not.
fn missing_tool(key: &str) -> Option<&'static str> {
    Some(match key {
        "k" => "The scale tool",
        "p" => "The pen tool",
        "s" => "Slices",
        "c" => "Comments",
        _ => return None,
    })
}
