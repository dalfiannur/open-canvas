//! Saving the document: over the file it came from, or to another.

use std::{
    fs,
    io::{self, Write as _},
    path::{Path, PathBuf},
};

use rune::{FileDialogOptions, Tx};

use super::{Editor, fig_files, layers};

impl Editor {
    /// Saves over the file the document came from, if anything changed since.
    pub(super) fn save(&mut self) {
        if !self.unsaved {
            return;
        }
        if let Some(path) = self.path.clone() {
            self.save_to(&path);
        }
    }

    pub(super) fn save_as(&self, tx: &mut Tx) {
        let Some(path) = &self.path else {
            return;
        };
        let options = FileDialogOptions {
            directory: path.parent().map(Path::to_owned),
            file_name: path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned()),
            filters: fig_files(),
            ..FileDialogOptions::default()
        };
        tx.save_file(options, |editor: &mut Self, answer, _| match answer {
            Ok(Some(path)) => editor.save_to(&path),
            Ok(None) => {}
            Err(error) => editor.error = Some(format!("Save dialog: {error:?}")),
        });
    }

    pub(super) fn save_to(&mut self, path: &Path) {
        let Some(document) = &mut self.document else {
            return;
        };
        let written = document
            .encode()
            .map_err(|error| error.to_string())
            .and_then(|file| {
                write_file(path, &file).map_err(|error| error.to_string())?;
                document.rebase(file).map_err(|error| error.to_string())
            });
        match written {
            Ok(()) => {
                self.path = Some(path.to_owned());
                self.error = None;
                self.unsaved = false;
                self.reread();
            }
            Err(error) => self.error = Some(format!("Not saved: {error}")),
        }
    }

    /// Shows the page as the saved file has it, which differs where an edit reaches further,
    /// such as into a component's instances.
    pub(super) fn reread(&mut self) {
        self.reorder_tree();
        if let Some(page) = self
            .document
            .as_ref()
            .and_then(|document| document.pages.get(self.page))
        {
            layers::refresh_all(&mut self.tree, &page.layers);
            self.selection.retain(|&id| page.layer(id).is_some());
        }
        self.rasters.clear();
        self.rebuild();
        self.inspect();
    }
}

/// Writes beside the file and renames over it, so a write that fails leaves the file whole. What
/// the file held before its first save stays beside it, in `<name>.bak`.
fn write_file(path: &Path, bytes: &[u8]) -> io::Result<()> {
    // Through a link, to the file it names.
    let path = fs::canonicalize(path).unwrap_or_else(|_| path.to_owned());
    let beside = |suffix: &str| {
        let mut name = path.clone().into_os_string();
        name.push(suffix);
        PathBuf::from(name)
    };
    let backup = beside(".bak");
    if path.exists() && !backup.exists() {
        fs::copy(&path, backup)?;
    }
    let draft = beside(".tmp");
    let mut file = fs::File::create(&draft)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    fs::rename(draft, path)
}
