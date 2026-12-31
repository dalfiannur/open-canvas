//! The `Export` section: the scales a layer or the page is exported at, and the export to PNG
//! files, which renders off the window's thread.

use std::{
    collections::HashMap,
    fs, io,
    path::{Path, PathBuf},
    sync::mpsc::{Receiver, channel},
    thread,
};

use image::{ExtendedColorType, ImageFormat, save_buffer_with_format};
use rune::{El, FileDialogOptions, Tx, Waker, icon, row};
use rune_kit_core::Placement;

use super::{
    Editor,
    chrome::{
        Popup, icon_button,
        menu::{Command, Item},
        title, words,
    },
    icons,
    inspector::{HALF, WIDE, pair, section},
};
use crate::scene::Picture;

/// The scales to export at, as Figma offers them.
const SCALES: [(&str, f32); 7] = [
    ("0.5x", 0.5),
    ("0.75x", 0.75),
    ("1x", 1.0),
    ("1.5x", 1.5),
    ("2x", 2.0),
    ("3x", 3.0),
    ("4x", 4.0),
];
const ONCE: usize = 2;
/// The scale each further row starts at, after those before it.
const NEXT: [usize; 7] = [ONCE, 4, 5, 6, 0, 1, 3];

/// What is exported: a layer of the shown page, or a page whole.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum Target {
    Layer(u32),
    Page(usize),
}

/// A file an export writes: what it shows, at which of `SCALES`.
#[derive(Debug, Clone, Copy)]
struct Job {
    target: Target,
    scale: usize,
}

#[derive(Default)]
pub(super) struct Exports {
    /// The rows of each target, as places in `SCALES`. They last until another file is opened.
    settings: HashMap<Target, Vec<usize>>,
    /// What the running export says once it is done.
    running: Option<Receiver<Result<String, String>>>,
    pub(super) waker: Option<Waker>,
}

impl Exports {
    /// Forgets the rows, whose layers are another file's.
    pub(super) fn forget(&mut self) {
        self.settings.clear();
    }
}

/// A layer's name as a file takes it.
fn file_stem(name: &str) -> String {
    let stem: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"/\:*?"<>|"#.contains(c) {
                '-'
            } else {
                c
            }
        })
        .collect();
    let stem = stem.trim().trim_start_matches('.');
    if stem.is_empty() {
        "Layer".to_owned()
    } else {
        stem.to_owned()
    }
}

/// `directory/name`, numbered where a file of that name is there already or `taken`.
fn free_path(directory: &Path, name: &str, taken: &[PathBuf]) -> PathBuf {
    let stem = name.strip_suffix(".png").unwrap_or(name);
    let mut path = directory.join(name);
    let mut number = 2;
    while path.exists() || taken.contains(&path) {
        path = directory.join(format!("{stem} ({number}).png"));
        number += 1;
    }
    path
}

/// Renders the picture and writes it as the PNG file at `path`, whole or not at all.
fn write_png(picture: Picture, path: &Path) -> Result<(), String> {
    let image = picture.render()?;
    let mut draft = path.as_os_str().to_owned();
    draft.push(".tmp");
    let draft = PathBuf::from(draft);
    let written = save_buffer_with_format(
        &draft,
        &image.rgba,
        image.width,
        image.height,
        ExtendedColorType::Rgba8,
        ImageFormat::Png,
    )
    .map_err(|error| error.to_string())
    .and_then(|()| fs::rename(&draft, path).map_err(|error| io::Error::to_string(&error)));
    if written.is_err() && draft.exists() {
        // The half-written draft; the error that left it is the one to tell.
        if let Err(error) = fs::remove_file(&draft) {
            eprintln!("{}: {error}", draft.display());
        }
    }
    written
}

impl Editor {
    /// What an export takes now: the selected layers, or with none the page.
    fn export_targets(&self) -> Vec<Target> {
        if self.selection.is_empty() {
            vec![Target::Page(self.page)]
        } else {
            self.selection.iter().copied().map(Target::Layer).collect()
        }
    }

    fn target_name(&self, target: Target) -> String {
        let name = match target {
            Target::Layer(id) => self
                .current_page()
                .and_then(|page| page.layer(id))
                .map(|layer| layer.name.as_str()),
            Target::Page(page) => self
                .document
                .as_ref()
                .and_then(|document| document.pages.get(page))
                .map(|page| page.name.as_str()),
        };
        name.unwrap_or_default().to_owned()
    }

    fn scales(&self, target: Target) -> &[usize] {
        match self.exports.settings.get(&target) {
            Some(rows) if !rows.is_empty() => rows,
            // One exported with no row set is exported as it is.
            _ => &[ONCE],
        }
    }

    pub(super) fn add_export(&mut self) {
        for target in self.export_targets() {
            let rows = self.exports.settings.entry(target).or_default();
            rows.push(NEXT.get(rows.len()).copied().unwrap_or(ONCE));
        }
    }

    pub(super) fn set_export_scale(&mut self, row: usize, scale: usize) {
        for target in self.export_targets() {
            if let Some(held) = self
                .exports
                .settings
                .get_mut(&target)
                .and_then(|rows| rows.get_mut(row))
            {
                *held = scale;
            }
        }
    }

    fn remove_export(&mut self, row: usize) {
        for target in self.export_targets() {
            if let Some(rows) = self.exports.settings.get_mut(&target)
                && row < rows.len()
            {
                rows.remove(row);
            }
        }
    }

    /// The files an export writes now, each with its name.
    fn jobs(&self) -> Vec<(String, Job)> {
        let mut jobs = Vec::new();
        for target in self.export_targets() {
            let stem = file_stem(&self.target_name(target));
            for &scale in self.scales(target) {
                let suffix = if scale == ONCE {
                    String::new()
                } else {
                    format!("@{}", SCALES[scale].0)
                };
                jobs.push((format!("{stem}{suffix}.png"), Job { target, scale }));
            }
        }
        jobs
    }

    /// Asks where the files go, then writes them: one file by a save dialog, several into a
    /// folder.
    pub(super) fn export(&mut self, tx: &mut Tx) {
        if self.document.is_none() {
            return;
        }
        if self.exports.running.is_some() {
            self.notice = Some("An export is still running".into());
            return;
        }
        let jobs = self.jobs();
        let filters = vec![("PNG image".to_owned(), vec!["png".to_owned()])];
        if let [(name, job)] = &jobs[..] {
            let job = *job;
            let options = FileDialogOptions {
                file_name: Some(name.clone()),
                filters,
                ..FileDialogOptions::default()
            };
            tx.save_file(options, move |editor: &mut Self, answer, _| match answer {
                Ok(Some(mut path)) => {
                    if !path
                        .extension()
                        .is_some_and(|extension| extension.eq_ignore_ascii_case("png"))
                    {
                        path.as_mut_os_string().push(".png");
                    }
                    editor.start_export(vec![(path, job)]);
                }
                Ok(None) => {}
                Err(error) => editor.error = Some(format!("Export dialog: {error:?}")),
            });
        } else {
            let options = FileDialogOptions::default();
            tx.open_folder(options, move |editor: &mut Self, answer, _| match answer {
                Ok(Some(directory)) => editor.export_into(&directory),
                Ok(None) => {}
                Err(error) => editor.error = Some(format!("Export dialog: {error:?}")),
            });
        }
    }

    /// Writes every file of the export into `directory`, over none that is there.
    pub(super) fn export_into(&mut self, directory: &Path) {
        let mut files: Vec<(PathBuf, Job)> = Vec::new();
        for (name, job) in self.jobs() {
            let taken: Vec<PathBuf> = files.iter().map(|(path, _)| path.clone()).collect();
            files.push((free_path(directory, &name, &taken), job));
        }
        self.start_export(files);
    }

    /// Builds the pictures as the layers stand now, and renders and writes them on a thread of
    /// their own.
    fn start_export(&mut self, files: Vec<(PathBuf, Job)>) {
        let mut pictures = Vec::with_capacity(files.len());
        for (path, job) in files {
            let Some(page) = self.current_page() else {
                return;
            };
            let ids = match job.target {
                Target::Layer(id) => vec![id],
                Target::Page(_) => page.layers.iter().map(|layer| layer.id).collect(),
            };
            let Some(picture) = Picture::of(page, &ids, SCALES[job.scale].1, &self.web_fonts)
            else {
                let name = self.target_name(job.target);
                self.error = Some(format!("Nothing of {name} shows to export"));
                return;
            };
            pictures.push((path, picture));
        }
        let (done, running) = channel();
        let waker = self.exports.waker.clone();
        let spawned = thread::Builder::new().name("export".into()).spawn(move || {
            let said = match &pictures[..] {
                [(path, _)] => format!("Exported {}", path.display()),
                all => format!("Exported {} files", all.len()),
            };
            let outcome = pictures
                .into_iter()
                .try_for_each(|(path, picture)| {
                    write_png(picture, &path)
                        .map_err(|error| format!("Not exported: {}: {error}", path.display()))
                })
                .map(|()| said);
            // The window may be gone, and then nobody is told.
            if done.send(outcome).is_ok()
                && let Some(waker) = waker
            {
                waker();
            }
        });
        match spawned {
            Ok(_) => {
                self.exports.running = Some(running);
                self.error = None;
                self.notice = Some("Exporting\u{2026}".into());
            }
            Err(error) => self.error = Some(format!("Not exported: {error}")),
        }
    }

    /// Takes in what a finished export says; false while none has.
    pub(super) fn collect_export(&mut self) -> bool {
        let Some(outcome) = self
            .exports
            .running
            .as_ref()
            .and_then(|running| running.try_recv().ok())
        else {
            return false;
        };
        self.tell_export(outcome);
        true
    }

    fn tell_export(&mut self, outcome: Result<String, String>) {
        self.exports.running = None;
        match outcome {
            Ok(said) => self.notice = Some(said),
            Err(error) => self.error = Some(error),
        }
    }

    /// Waits for the running export to end.
    #[cfg(test)]
    pub(super) fn finish_export(&mut self) {
        if let Some(running) = &self.exports.running {
            let outcome = running
                .recv()
                .unwrap_or_else(|error| Err(format!("The export thread ended: {error}")));
            self.tell_export(outcome);
        }
    }

    /// A box that opens the menu of one of a row's choices.
    fn export_choice(
        &self,
        popup: Popup,
        key: String,
        name: &str,
        shown: &str,
        items: &[(Item, Option<&'static rune::Icon>)],
        overlays: &mut Vec<El>,
    ) -> El {
        let t = self.tokens();
        let trigger = row()
            .key(key)
            .w(HALF)
            .h(24.0)
            .px(8.0)
            .radius(5.0)
            .center_y()
            .fill(t.field)
            .label(name)
            .child(words(shown, t.text))
            .child(rune::el().grow(1.0))
            .child(icon(&icons::CHEVRON, 14.0).color(t.muted));
        self.dropdown(popup, trigger, items, Placement::BottomStart, overlays)
    }

    fn export_row(&self, at: usize, scale: usize, overlays: &mut Vec<El>) -> El {
        let scales: Vec<_> = SCALES
            .iter()
            .enumerate()
            .map(|(index, &(name, _))| ((name, "", Command::ExportScale(at, index)), None))
            .collect();
        let formats = [
            (("PNG", "", Command::Nothing), None),
            (("JPG", "", Command::Soon("Exporting JPG")), None),
            (("SVG", "", Command::Soon("Exporting SVG")), None),
            (("PDF", "", Command::Soon("Exporting PDF")), None),
        ];
        let scale = self.export_choice(
            Popup::ExportScale(at),
            format!("export-scale-{at}"),
            "Export scale",
            SCALES[scale].0,
            &scales,
            overlays,
        );
        let format = self.export_choice(
            Popup::ExportFormat(at),
            format!("export-format-{at}"),
            "Export format",
            "PNG",
            &formats,
            overlays,
        );
        let remove = icon_button(self, &icons::MINUS, &format!("Remove export {at}"), false)
            .on_press(move |editor: &mut Self| editor.remove_export(at));
        pair(scale, format, Some(remove)).key(format!("export-row-{at}"))
    }

    /// The `Export` section of what is selected, or of the page.
    pub(super) fn export_section(&self, overlays: &mut Vec<El>) -> El {
        let t = self.tokens();
        let add = icon_button(self, &icons::PLUS, "Add export", false)
            .on_press(|editor: &mut Self| editor.add_export());
        let targets = self.export_targets();
        let rows = targets
            .first()
            .and_then(|target| self.exports.settings.get(target))
            .map_or(&[][..], Vec::as_slice);
        let mut body: Vec<El> = rows
            .iter()
            .enumerate()
            .map(|(at, &scale)| self.export_row(at, scale, overlays))
            .collect();
        if !body.is_empty() {
            let named = match targets[..] {
                [target] => format!("Export {}", self.target_name(target)),
                _ => format!("Export {} layers", targets.len()),
            };
            body.push(
                row()
                    .key("export")
                    .w(WIDE)
                    .h(32.0)
                    .px(8.0)
                    .radius(5.0)
                    .center()
                    .border(1.0, t.border)
                    .hover(t.hover)
                    .label("Export")
                    .on_press(|editor: &mut Self, tx: &mut Tx| editor.export(tx))
                    .child(title(named, t.text).truncate()),
            );
        }
        section(self, "Export", vec![add], body)
    }
}
