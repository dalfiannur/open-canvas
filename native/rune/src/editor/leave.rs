//! Asking before unsaved edits are lost: by closing the window, quitting, or opening another
//! file.

use std::path::PathBuf;

use rune::{CloseResponse, El, QuitResponse, Tx, row};
use rune_kit_core::{Button, ButtonVariant, Dialog};

use super::Editor;

/// What waits until the unsaved edits are saved or given up.
pub(super) enum Leaving {
    Close,
    Quit,
    Open(PathBuf),
}

impl Editor {
    /// Opens a file, once unsaved edits are dealt with.
    pub(super) fn request_open(&mut self, path: PathBuf) {
        // A question already asked is answered first.
        if self.leaving.is_some() {
            return;
        }
        if self.unsaved {
            self.leaving = Some(Leaving::Open(path));
        } else {
            self.open(&path);
        }
    }

    pub fn close_requested(&mut self, _: &mut Tx) -> CloseResponse {
        if self.unsaved {
            self.leaving = Some(Leaving::Close);
            CloseResponse::Defer
        } else {
            CloseResponse::Close
        }
    }

    pub fn quit_requested(&mut self, _: &mut Tx) -> QuitResponse {
        if self.unsaved {
            self.leaving = Some(Leaving::Quit);
            QuitResponse::Defer
        } else {
            QuitResponse::Quit
        }
    }

    fn stay(&mut self, tx: &mut Tx) {
        if matches!(self.leaving.take(), Some(Leaving::Quit)) {
            tx.cancel_quit();
        }
    }

    fn leave(&mut self, tx: &mut Tx) {
        match self.leaving.take() {
            Some(Leaving::Close) => tx.close_window(),
            Some(Leaving::Quit) => tx.quit(),
            Some(Leaving::Open(path)) => self.open(&path),
            None => {}
        }
    }

    /// Stays if the save fails, with the reason in the status line.
    fn save_and_leave(&mut self, tx: &mut Tx) {
        self.save();
        if self.unsaved {
            self.stay(tx);
        } else {
            self.leave(tx);
        }
    }
}

/// The question, over the window while something waits for its answer.
pub(super) fn dialog(editor: &Editor) -> Vec<El> {
    let kit = editor.kit();
    let button = |label: &str, variant| Button::new(label).variant(variant);
    let answers = row()
        .w_full()
        .gap(8.0)
        .justify_end()
        .child(
            button("Cancel", ButtonVariant::Neutral)
                .on_press(|editor: &mut Editor, tx: &mut Tx| editor.stay(tx))
                .build(kit)
                .key("cancel"),
        )
        .child(
            button("Don't save", ButtonVariant::Danger)
                .on_press(|editor: &mut Editor, tx: &mut Tx| editor.leave(tx))
                .build(kit)
                .key("discard"),
        )
        .child(
            button("Save", ButtonVariant::Submit)
                .on_press(|editor: &mut Editor, tx: &mut Tx| editor.save_and_leave(tx))
                .build(kit)
                .key("save"),
        );
    let mut layer = Vec::new();
    Dialog::alert("unsaved", "Save your changes?")
        .description("Changes you don't save are lost.")
        .open(editor.leaving.is_some())
        .fit()
        .on_close_tx(|editor: &mut Editor, tx| editor.stay(tx))
        .footer(answers)
        .build(kit, &mut layer);
    layer
}
