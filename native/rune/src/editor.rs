//! The editor window: a toolbar, the pages and layer tree, the canvas, and the properties of the
//! selected layer, over one opened document.

mod canvas;
mod inspector;
mod layers;
mod leave;
mod resize;
mod save;
#[cfg(test)]
mod tests;

use std::{
    collections::HashSet,
    path::{Path, PathBuf},
};

use open_pencil_native_model::{
    document::{Document, Layer, Page},
    history::{History, Property},
    view::View,
};
use rune::{
    Color, Cursor, Cx, El, FileDialogOptions, Key, KeyEvent, Live, TextStyle, Tx, Waker, col, el,
    row, text,
};
use rune_kit_core::{Button, ButtonVariant, Kit, TreeModel};

use crate::scene::{Rasters, Scene, TextMeasure};
use crate::webfonts::WebFonts;
use canvas::Dragging;
use inspector::Inspector;
use leave::Leaving;

const LAYERS_WIDTH: f32 = 240.0;
const INSPECTOR_WIDTH: f32 = 260.0;
const TOOLBAR_HEIGHT: f32 = 40.0;
const STATUS_HEIGHT: f32 = 24.0;
const ZOOM_STEP: f32 = 1.25;

/// [`History::undo`] or [`History::redo`].
type Travel = fn(&mut History, &mut [Page]) -> Option<(usize, u32)>;

pub struct Editor {
    document: Option<Document>,
    path: Option<PathBuf>,
    page: usize,
    selected: Option<u32>,
    view: View,
    /// The canvas's size: the window's less its panels as asked for, then as laid out.
    size: [f32; 2],
    /// The page stays fitted as the canvas changes size, until the view is panned or zoomed.
    fitted: bool,
    scene: Option<Scene>,
    rasters: Rasters,
    web_fonts: WebFonts,
    /// Pixels per page unit of `rasters`.
    resolution: f64,
    drag: Option<Dragging>,
    /// The pointer's shape over the canvas: that of the resize handle under it.
    cursor: Cursor,
    history: History,
    /// Edited since it was opened or saved.
    unsaved: bool,
    /// What asked to leave the unsaved edits behind.
    leaving: Option<Leaving>,
    space: bool,
    error: Option<String>,
    /// Why the last thing asked of the selection was not done, until the selection changes.
    notice: Option<String>,
    /// Where the scene's corner is drawn and how large, which Rune scales the built scene by.
    camera_offset: Live<[f32; 2]>,
    camera_zoom: Live<f32>,
    /// The page's layers as the tree shows them.
    tree: TreeModel<layers::Node>,
    inspector: Inspector,
    kit: Kit,
}

impl Editor {
    #[must_use]
    pub fn new(path: Option<&Path>, (width, height): (f32, f32)) -> Self {
        let mut editor = Self {
            document: None,
            path: None,
            page: 0,
            selected: None,
            view: View::default(),
            size: [
                width - LAYERS_WIDTH - INSPECTOR_WIDTH,
                height - TOOLBAR_HEIGHT - STATUS_HEIGHT,
            ],
            fitted: false,
            scene: None,
            rasters: Rasters::new(),
            web_fonts: WebFonts::default(),
            resolution: 1.0,
            drag: None,
            cursor: Cursor::Default,
            history: History::default(),
            unsaved: false,
            leaving: None,
            space: false,
            error: None,
            notice: None,
            camera_offset: Live::new([0.0, 0.0]),
            camera_zoom: Live::new(1.0),
            tree: layers::empty(),
            inspector: Inspector::default(),
            kit: Kit::neutral(true),
        };
        if let Some(path) = path {
            editor.open(path);
        }
        editor
    }

    fn open(&mut self, path: &Path) {
        let result = std::fs::read(path)
            .map_err(|error| error.to_string())
            .and_then(|bytes| Document::open(bytes).map_err(|error| error.to_string()))
            .and_then(|mut document| {
                document.load_page(0).map_err(|error| error.to_string())?;
                Ok(document)
            });
        match result {
            Ok(document) => {
                self.document = Some(document);
                self.path = Some(path.to_owned());
                self.error = None;
                self.history = History::default();
                self.unsaved = false;
                self.enter_page(0);
            }
            Err(error) => self.error = Some(format!("{}: {error}", path.display())),
        }
    }

    fn show_page(&mut self, page: usize) {
        let Some(document) = &mut self.document else {
            return;
        };
        if page >= document.pages.len() || page == self.page {
            return;
        }
        match document.load_page(page) {
            Ok(()) => self.enter_page(page),
            Err(error) => self.error = Some(error.to_string()),
        }
    }

    fn enter_page(&mut self, page: usize) {
        self.page = page;
        self.drag = None;
        self.tree = self
            .current_page()
            .map_or_else(layers::empty, layers::model);
        self.select(None);
        self.rasters.clear();
        self.rebuild();
        self.fit();
        if let Some(scene) = &self.scene {
            for (cause, count) in &scene.notes.causes {
                eprintln!("{count:>5}  {cause}");
            }
            for (face, count) in &scene.notes.missing_fonts {
                eprintln!("{count:>5}  font {face} is not installed");
            }
        }
    }

    fn current_page(&self) -> Option<&Page> {
        self.document.as_ref()?.pages.get(self.page)
    }

    fn selected_layer(&self) -> Option<&Layer> {
        let (layer, _) = self.current_page()?.with_world(self.selected?)?;
        Some(layer)
    }

    fn select(&mut self, id: Option<u32>) {
        self.selected = id;
        self.notice = None;
        self.inspect();
    }

    /// Puts a copy of the selected layer after it and selects the copy, or says why there is
    /// none.
    fn duplicate(&mut self, tx: &mut Tx) {
        let (Some(document), Some(id)) = (&mut self.document, self.selected) else {
            return;
        };
        let copy = match document.duplicate(self.page, id) {
            Ok(copy) => copy,
            Err(refusal) => {
                self.notice = Some(refusal.to_string());
                return;
            }
        };
        let made = copy.id;
        self.history.seal();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        if !self
            .history
            .insert(&mut document.pages, self.page, id, copy, &mut measure)
        {
            return;
        }
        self.restructure();
        self.select(Some(made));
        layers::follow(&mut self.tree, Some(made), tx);
    }

    /// Deletes the selected layer, or says why it cannot be.
    fn delete(&mut self, tx: &mut Tx) {
        let (Some(document), Some(id)) = (&mut self.document, self.selected) else {
            return;
        };
        if let Err(refusal) = document.removable(self.page, id, &self.history) {
            self.notice = Some(refusal.to_string());
            return;
        }
        self.history.seal();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        if !self
            .history
            .remove(&mut document.pages, self.page, id, &mut measure)
        {
            return;
        }
        self.restructure();
        self.select(None);
        layers::follow(&mut self.tree, None, tx);
    }

    /// Shows the page again after a layer was added to it or taken out of it.
    fn restructure(&mut self) {
        self.unsaved = true;
        self.drag = None;
        self.rasters.clear();
        self.reorder_tree();
        self.rebuild();
    }

    /// Gives a layer of the shown page a property's value, as part of the history, and lays out
    /// what that changes. False if it changes nothing.
    fn record(&mut self, id: u32, property: &Property) -> bool {
        let page = self.page;
        let changed = self.document.as_mut().is_some_and(|document| {
            let mut measure = TextMeasure {
                fonts: &self.web_fonts,
            };
            self.history
                .set(&mut document.pages, page, id, property, &mut measure)
        });
        self.unsaved |= changed;
        // Layout may have resized layers elsewhere, whose rasterized paints are of their size.
        if changed && self.history.followed() {
            self.rasters.clear();
        }
        if changed && matches!(property, Property::Order(_)) {
            self.reorder_tree();
        }
        changed
    }

    fn reorder_tree(&mut self) {
        if let Some(page) = self
            .document
            .as_ref()
            .and_then(|document| document.pages.get(self.page))
        {
            self.tree = layers::reorder(&self.tree, page);
        }
    }

    /// Draws a layer again, in the tree too, after its properties changed.
    fn refresh(&mut self, id: u32) {
        let Some((layer, _)) = self
            .document
            .as_ref()
            .and_then(|document| document.pages.get(self.page)?.with_world(id))
        else {
            return;
        };
        layers::refresh(&mut self.tree, layer);
        // A rasterized paint depends on the layer's size, paint, and opacity, and on what it
        // holds through inherited opacity.
        let mut stale = HashSet::new();
        ids(layer, &mut stale);
        self.rasters.retain(|(id, _), _| !stale.contains(id));
        self.rebuild();
    }

    fn set_visible(&mut self, id: u32, visible: bool) {
        // A step of its own, also when the checkbox is toggled by key.
        self.history.seal();
        if self.record(id, &Property::Visible(visible)) {
            self.refresh(id);
        }
        self.history.seal();
    }

    /// Undoes or redoes a step, then shows and selects the layer it changed.
    fn travel(&mut self, step: Travel, tx: &mut Tx) {
        let Some(document) = &mut self.document else {
            return;
        };
        let Some((page, id)) = step(&mut self.history, &mut document.pages) else {
            return;
        };
        self.drag = None;
        self.unsaved = true;
        self.show_page(page);
        self.rasters.clear();
        if self.history.restructured() {
            self.reorder_tree();
        }
        // A removal made again leaves nothing to show.
        let shown = self
            .current_page()
            .is_some_and(|page| page.layer(id).is_some())
            .then_some(id);
        match shown {
            Some(id) => self.refresh(id),
            None => self.rebuild(),
        }
        self.select(shown);
        layers::follow(&mut self.tree, shown, tx);
    }

    fn pick_file(tx: &mut Tx) {
        let options = FileDialogOptions {
            filters: fig_files(),
            ..FileDialogOptions::default()
        };
        tx.open_file(options, |editor: &mut Self, answer, _| match answer {
            Ok(Some(path)) => editor.request_open(path),
            Ok(None) => {}
            Err(error) => editor.error = Some(format!("Open dialog: {error:?}")),
        });
    }

    /// The window's keys that nothing focused has taken.
    pub fn key_down(&mut self, event: &KeyEvent, tx: &mut Tx) -> bool {
        // A field being typed in keeps everything but shortcuts, and a question its answer.
        if self.leaving.is_some() || tx.text_focused() && !matches!(event.key, Key::Command(_)) {
            return false;
        }
        match &event.key {
            Key::Command('o') => Self::pick_file(tx),
            Key::Command('s' | 'S') if event.mods.shift => self.save_as(tx),
            Key::Command('s') => self.save(),
            Key::Command('z' | 'Z') if event.mods.shift => self.travel(History::redo, tx),
            Key::Command('d') => self.duplicate(tx),
            Key::Command('y') => self.travel(History::redo, tx),
            Key::Command('z') => self.travel(History::undo, tx),
            Key::Command('=' | '+') => self.zoom_about_center(ZOOM_STEP),
            Key::Command('-') => self.zoom_about_center(1.0 / ZOOM_STEP),
            Key::Command('0') => self.zoom_to_actual_size(),
            Key::Text(key) if key == " " => self.space = true,
            Key::Text(key) if event.mods.shift && (key == "1" || key == "!") => self.fit(),
            Key::PageDown => self.show_page(self.page + 1),
            Key::PageUp => self.show_page(self.page.saturating_sub(1)),
            Key::Delete | Key::Backspace => self.delete(tx),
            Key::Escape => {
                self.tree.clear_selection();
                self.select(None);
            }
            _ => return false,
        }
        true
    }

    /// Starts fetching the fonts the document names that this machine does not have, cached
    /// under `cache`, calling `waker` as they arrive.
    pub fn connect(&mut self, cache: Option<PathBuf>, download: bool, waker: Waker) {
        self.web_fonts.connect(cache, download, waker);
        if let Some(scene) = &self.scene {
            self.web_fonts
                .want(scene.notes.missing_fonts.keys().cloned());
        }
    }

    /// Takes in the fonts that have arrived.
    pub fn poll(&mut self, _now: f64, _: &mut Tx) -> bool {
        let arrived = self.web_fonts.receive();
        if arrived {
            self.rebuild();
        }
        arrived
    }

    pub fn key_up(&mut self, event: &KeyEvent, _: &mut Tx) -> bool {
        let released = matches!(&event.key, Key::Text(key) if key == " ");
        if released {
            self.space = false;
        }
        released
    }

    fn toolbar(&self) -> El {
        let button = |label: &str| Button::new(label).variant(ButtonVariant::Ghost);
        row()
            .w_full()
            .h(TOOLBAR_HEIGHT)
            .px(8.0)
            .gap(4.0)
            .center_y()
            .child(
                button("Open")
                    .on_press(|_: &mut Self, tx: &mut Tx| Self::pick_file(tx))
                    .build(&self.kit),
            )
            .child(
                button("Save")
                    .on_press(|editor: &mut Self| editor.save())
                    .build(&self.kit),
            )
            .child(
                button("Fit")
                    .on_press(|editor: &mut Self| editor.fit())
                    .build(&self.kit),
            )
            .child(
                button("100%")
                    .on_press(|editor: &mut Self| editor.zoom_to_actual_size())
                    .build(&self.kit),
            )
    }

    fn status(&self) -> El {
        let message = match (self.error.as_ref().or(self.notice.as_ref()), &self.path) {
            (Some(said), _) => said.clone(),
            (None, Some(path)) if self.unsaved => format!("{}  \u{2022} edited", path.display()),
            (None, Some(path)) => path.display().to_string(),
            (None, None) => "Open a .fig file with Ctrl+O, or drop one on the window".to_owned(),
        };
        let color = if self.error.is_some() {
            self.kit.c.danger.fg
        } else {
            self.kit.c.text_muted
        };
        let label = |content: String, color: Color| {
            text(content).font(TextStyle::new(12.0, 400.0)).color(color)
        };
        row()
            .w_full()
            .h(STATUS_HEIGHT)
            .px(10.0)
            .center_y()
            .child(label(message, color))
            .child(el().grow(1.0))
            .child(label(
                format!("{:.0}%", self.view.zoom * 100.0),
                self.kit.c.text_muted,
            ))
    }
}

fn fig_files() -> Vec<(String, Vec<String>)> {
    vec![("Figma file".to_owned(), vec!["fig".to_owned()])]
}

fn ids(layer: &Layer, out: &mut HashSet<u32>) {
    out.insert(layer.id);
    for child in &layer.children {
        ids(child, out);
    }
}

pub fn view(editor: &Editor, cx: &mut Cx<Editor>) -> El {
    let (width, height) = cx.window_size();
    let border = editor.kit.c.border_weak;
    let rule = || el().w_full().h(1.0).fill(border);
    col()
        .size(width, height)
        .fill(editor.kit.c.bg_base)
        // Each press begins another step of the history, and so does committing a field.
        .on_any_press(|editor: &mut Editor, _, _, _| editor.history.seal())
        .on_key_preview(|editor: &mut Editor, event, _| {
            if matches!(event.key, Key::Enter | Key::Tab) {
                editor.history.seal();
            }
            false
        })
        .on_drop_files(|editor: &mut Editor, paths, _| {
            if let Some(path) = paths.first() {
                editor.request_open(path.clone());
            }
        })
        .child(editor.toolbar())
        .child(rule())
        .child(
            row()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .child(layers::panel(editor))
                .child(el().w(1.0).h_full().fill(border))
                .child(editor.canvas())
                .child(el().w(1.0).h_full().fill(border))
                .child(inspector::panel(editor)),
        )
        .child(rule())
        .child(editor.status())
        .children(leave::dialog(editor))
}
