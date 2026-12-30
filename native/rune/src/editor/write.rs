//! Typing a text on the canvas: a field over the layer, set as its text is, in place of it.

use open_pencil_native_model::{history::Property, text::Align as TextAlign, view::deeper};
use rune::{Align, El, TextEdit, Tx, text_input};

use super::{Editor, layers};
use crate::scene::{Field, TextMeasure};

/// The key of the field over the text being written.
pub(super) const FIELD: &str = "canvas-text";

impl Editor {
    /// Types the text of the layer `id` on the canvas, all of it selected. Nothing for a layer
    /// that is no text.
    pub(super) fn write(&mut self, id: u32, tx: &mut Tx) {
        let Some(characters) = self
            .current_page()
            .and_then(|page| page.layer(id)?.text.as_ref())
            .map(|text| text.characters.clone())
        else {
            return;
        };
        self.stop_writing();
        self.select(Some(id));
        layers::follow(&mut self.tree, &self.selection, tx);
        let length = characters.len();
        self.written = TextEdit::new(characters);
        self.written.set_selection(0, length);
        self.writing = Some(id);
        self.history.seal();
        self.rebuild();
        tx.focus_when_shown(FIELD, false);
    }

    /// What a press at a canvas point does before it takes hold of anything. One on the text
    /// being written is its field's, and one elsewhere leaves it. A second one goes a level
    /// further into the selected layer, or types the selected text. True where that is all the
    /// press does.
    pub(super) fn press_twice(&mut self, hit: Option<u32>, clicks: u32, tx: &mut Tx) -> bool {
        if self.writing.is_some() {
            if hit == self.writing {
                return true;
            }
            self.stop_writing();
        }
        let Some(hit) = hit.filter(|_| clicks > 1 && self.tool.is_none()) else {
            return false;
        };
        let (Some(page), Some(selected)) = (self.current_page(), self.selected()) else {
            return false;
        };
        if let Some(next) = deeper(page, hit, selected) {
            self.select(Some(next));
            layers::follow(&mut self.tree, &self.selection, tx);
            return false;
        }
        let text = selected == hit && page.layer(hit).is_some_and(|layer| layer.text.is_some());
        if text {
            self.drag = None;
            self.write(hit, tx);
        }
        text
    }

    /// Leaves the text being written as it is, and takes out one that was left empty where it
    /// may be.
    pub(super) fn stop_writing(&mut self) {
        let Some(id) = self.writing.take() else {
            return;
        };
        self.history.seal();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        let removed = self.written.text.is_empty()
            && self.document.as_mut().is_some_and(|document| {
                document.removable(self.page, id, &self.history).is_ok()
                    && self
                        .history
                        .remove(&mut document.pages, self.page, id, &mut measure)
            });
        if removed {
            self.selection.retain(|&held| held != id);
            self.restructure();
            self.inspect();
        } else {
            self.rebuild();
        }
    }

    /// Gives the layer being written what the field now holds.
    fn typed(&mut self) {
        let Some(id) = self.writing else {
            return;
        };
        let characters = self.written.text.clone();
        if self.record(id, &Property::Characters(characters.clone())) {
            self.refresh(id);
            self.inspector.characters = TextEdit::new(characters);
            self.inspect_geometry();
        }
    }

    /// The field over the text being written, in the scene's units.
    pub(super) fn field(&self, field: &Field) -> El {
        let align = match field.align {
            TextAlign::Left => Align::Start,
            TextAlign::Center => Align::Center,
            TextAlign::Right => Align::End,
        };
        text_input(&self.written, field.style)
            .key(FIELD)
            .color(field.color)
            .align(align)
            .w(field.width)
            .return_inserts_newline(true)
            .on_edit(|editor: &mut Self| &mut editor.written)
            .on_input_change(|editor: &mut Self, _| editor.typed())
            // The platform's command key with Return.
            .on_submit(|editor: &mut Self, tx| {
                editor.stop_writing();
                tx.blur();
            })
            .absolute(field.at[0], field.at[1])
    }
}
