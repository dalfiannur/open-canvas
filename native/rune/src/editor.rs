//! The editor window, laid out as Figma's: the navigation bar, the pages and layer tree, the
//! canvas with its toolbar, and the properties of the selected layer, over one opened document.

mod arrange;
mod booleans;
mod canvas;
mod chrome;
mod clipboard;
mod components;
mod constraints;
mod corners;
mod create;
mod effects;
mod export;
mod grids;
mod grouping;
mod hover;
mod icons;
mod inspector;
mod keys;
mod layers;
mod leave;
mod masks;
mod nudge;
mod pages;
mod points;
mod properties;
mod resize;
mod save;
mod sizing;
mod stack;
mod styles;
#[cfg(test)]
mod tests;
mod theme;
mod tree_drag;
mod turning;
mod typography;
mod write;

use std::{
    cell::Cell,
    collections::HashSet,
    path::{Path, PathBuf},
};

use open_pencil_native_model::{
    clipboard::Clip,
    create::NewLayer,
    document::{Document, Layer, Page},
    history::{History, Property},
    view::{View, outermost},
};
use rune::{
    Cursor, Cx, El, FileDialogOptions, Key, Live, LiveShape, TextEdit, Tx, Waker, col, row,
};
use rune_kit_core::{Kit, TreeModel, root};

use crate::scene::{Rasters, Scene, TextMeasure};
use crate::webfonts::WebFonts;
use canvas::Dragging;
use chrome::{Chrome, NAV_WIDTH, upright};
use export::Exports;
use inspector::Inspector;
use leave::Leaving;
use theme::{Theme, Tokens};

const LAYERS_WIDTH: f32 = 240.0;
const INSPECTOR_WIDTH: f32 = 240.0;
/// The lines between the navigation bar, the sidebars, and the canvas.
const BORDERS: f32 = 3.0;
const ZOOM_STEP: f32 = 1.25;

/// [`History::undo`] or [`History::redo`].
type Travel = fn(&mut History, &mut [Page]) -> Option<(usize, u32)>;

pub struct Editor {
    document: Option<Document>,
    path: Option<PathBuf>,
    page: usize,
    /// The selected layers of the shown page, none holding another.
    selection: Vec<u32>,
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
    /// The kind of layer the next drag on the canvas makes, instead of selecting.
    tool: Option<NewLayer>,
    /// A drag on the canvas moves the view, as with the hand tool.
    hand: bool,
    /// The page's row a dragged page is over, and whether it would go below it.
    page_drop: Option<(usize, bool)>,
    /// The page whose name is being typed, and what the field holds.
    renaming_page: Option<usize>,
    page_name: TextEdit,
    /// The layer whose text is typed on the canvas, and what its field holds.
    writing: Option<u32>,
    written: TextEdit,
    /// The row a drag in the tree is over, where on it, and how tall it is.
    dropping: Option<(u32, tree_drag::Zone, f32)>,
    /// The layers last copied from the document.
    clip: Option<Clip>,
    /// The pointer's shape over the canvas: that of the tool, or of the resize handle under it.
    cursor: Cursor,
    /// The layer a click at the pointer would select, outlined on the canvas.
    hovered: Option<u32>,
    hover_outline: LiveShape,
    history: History,
    /// Where the steps of the arrow key being held begin.
    nudged: usize,
    /// Edited since it was opened or saved.
    unsaved: bool,
    /// Edited since instances were last brought up to date with their components.
    follow: bool,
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
    styles: styles::StylePanel,
    properties: properties::PropertyPanel,
    chrome: Chrome,
    exports: Exports,
    theme: Theme,
    /// Whether the window was last drawn dark, which the system decides unless a theme is chosen.
    dark: Cell<bool>,
    /// The kit light and dark.
    kits: [Kit; 2],
    /// Figma's menus are dark in both themes.
    menu_kit: Kit,
}

impl Editor {
    #[must_use]
    pub fn new(path: Option<&Path>, (width, height): (f32, f32)) -> Self {
        let mut editor = Self {
            document: None,
            path: None,
            page: 0,
            selection: Vec::new(),
            view: View::default(),
            size: [
                width - NAV_WIDTH - LAYERS_WIDTH - INSPECTOR_WIDTH - BORDERS,
                height,
            ],
            fitted: false,
            scene: None,
            rasters: Rasters::new(),
            web_fonts: WebFonts::default(),
            resolution: 1.0,
            drag: None,
            tool: None,
            hand: false,
            page_drop: None,
            renaming_page: None,
            page_name: TextEdit::default(),
            writing: None,
            written: TextEdit::default(),
            dropping: None,
            clip: None,
            cursor: Cursor::Default,
            hovered: None,
            hover_outline: LiveShape::default(),
            history: History::default(),
            nudged: 0,
            unsaved: false,
            follow: false,
            leaving: None,
            space: false,
            error: None,
            notice: None,
            camera_offset: Live::new([0.0, 0.0]),
            camera_zoom: Live::new(1.0),
            tree: layers::empty(),
            inspector: Inspector::default(),
            styles: styles::StylePanel::default(),
            properties: properties::PropertyPanel::default(),
            chrome: Chrome::default(),
            exports: Exports::default(),
            theme: Theme::default(),
            dark: Cell::new(false),
            kits: [theme::kit(false), theme::kit(true)],
            menu_kit: theme::kit(true),
        };
        if let Some(path) = path {
            editor.open(path);
        }
        editor
    }

    /// The kit in the colors the window was last drawn in.
    fn kit(&self) -> &Kit {
        &self.kits[usize::from(self.dark.get())]
    }

    fn tokens(&self) -> Tokens {
        Tokens::new(self.dark.get())
    }

    fn rename(&mut self, id: u32, name: &str) {
        if name.is_empty() {
            return;
        }
        self.history.seal();
        if self.record(id, &Property::Name(name.to_owned())) {
            self.refresh(id);
        }
        self.history.seal();
    }

    fn open(&mut self, path: &Path) {
        let result = std::fs::read(path)
            .map_err(|error| error.to_string())
            .and_then(|bytes| Document::open(bytes).map_err(|error| error.to_string()))
            .and_then(|mut document| {
                let first = document.page_order().first().copied().unwrap_or(0);
                document
                    .load_page(first)
                    .map_err(|error| error.to_string())?;
                Ok((document, first))
            });
        match result {
            Ok((document, first)) => {
                self.writing = None;
                self.renaming_page = None;
                // Its layers are records of the file left behind.
                self.clip = None;
                self.exports.forget();
                self.document = Some(document);
                self.path = Some(path.to_owned());
                self.error = None;
                self.history = History::default();
                self.unsaved = false;
                self.enter_page(first);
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
        self.stop_writing();
        self.page = page;
        self.drag = None;
        self.hovered = None;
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
        let (layer, _) = self.current_page()?.with_world(self.selected()?)?;
        Some(layer)
    }

    /// The selected layer, where one alone is.
    fn selected(&self) -> Option<u32> {
        match self.selection[..] {
            [id] => Some(id),
            _ => None,
        }
    }

    fn select(&mut self, id: Option<u32>) {
        self.choose(id.into_iter().collect());
    }

    fn choose(&mut self, selection: Vec<u32>) {
        if self.writing.is_some_and(|id| selection != [id]) {
            self.stop_writing();
        }
        let selection_changed = self.selection != selection;
        self.selection = selection;
        self.notice = None;
        self.styles.picking = None;
        self.styles.editing = None;
        if selection_changed {
            self.properties.editing = None;
        }
        self.inspect();
    }

    /// Selects every shown layer beside the first selected one, or else every one of the page.
    fn select_siblings(&mut self, tx: &mut Tx) {
        let Some(page) = self.current_page() else {
            return;
        };
        let parent = self.selection.first().and_then(|&id| page.parent_of(id));
        let layers = parent.map_or(&page.layers, |parent| &parent.children);
        let ids = layers
            .iter()
            .filter(|layer| layer.visible)
            .map(|layer| layer.id)
            .collect();
        self.choose(ids);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Puts copies of the selected layers after them and selects the copies, or says why there
    /// are none.
    fn duplicate(&mut self, tx: &mut Tx) {
        let Some(document) = &mut self.document else {
            return;
        };
        if self.selection.is_empty() {
            return;
        }
        let copies = match document.duplicate_all(self.page, &self.selection) {
            Ok(copies) => copies,
            Err(refusal) => {
                self.notice = Some(refusal.to_string());
                return;
            }
        };
        self.history.seal();
        let mark = self.history.mark();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        let mut made = Vec::with_capacity(copies.len());
        for (after, copy) in copies {
            made.push(copy.id);
            self.history
                .insert(&mut document.pages, self.page, after, copy, &mut measure);
        }
        self.history.join(mark, false);
        self.restructure();
        self.choose(made);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Deletes the selected layers that can be, and says why where one cannot.
    fn delete(&mut self, tx: &mut Tx) {
        let Some(document) = &mut self.document else {
            return;
        };
        self.history.seal();
        let mark = self.history.mark();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        let mut left = self.selection.clone();
        // A component waits for the instances deleted with it.
        let refused = loop {
            let mut kept = Vec::new();
            let mut refused = None;
            for &id in &left {
                match document.removable(self.page, id, &self.history) {
                    Ok(()) => {
                        self.history
                            .remove(&mut document.pages, self.page, id, &mut measure);
                    }
                    Err(refusal) => {
                        refused = Some(refusal);
                        kept.push(id);
                    }
                }
            }
            let stuck = kept.len() == left.len();
            left = kept;
            if stuck || left.is_empty() {
                break refused;
            }
        };
        if self.history.mark() > mark {
            self.history.join(mark, false);
            self.restructure();
            self.choose(left);
            layers::follow(&mut self.tree, &self.selection, tx);
        }
        self.notice = refused.map(|refusal| refusal.to_string());
    }

    /// Shows the page again after a layer was added to it or taken out of it.
    fn restructure(&mut self) {
        self.edited();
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
        if changed {
            self.edited();
        }
        // Layout may have resized layers elsewhere, whose rasterized paints are of their size.
        if changed && self.history.followed() {
            self.rasters.clear();
        }
        // A mask shown or hidden keeps other rows to it, or lets them go.
        let masks = matches!(property, Property::Visible(_))
            && self
                .current_page()
                .and_then(|page| page.layer(id))
                .is_some_and(|layer| layer.mask.is_some());
        if changed && (masks || matches!(property, Property::Order(_))) {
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
        self.stop_writing();
        let Some(document) = &mut self.document else {
            return;
        };
        let Some((page, _)) = step(&mut self.history, &mut document.pages) else {
            return;
        };
        // A style is edited on the canvas a file keeps it on, which is no page to show.
        let shown = !document.pages[page].internal;
        // What instances place and say of properties shows once the file is read again.
        if self.history.reshaped()
            && let Err(error) = document.propagate()
        {
            self.notice = Some(format!("Instances not updated: {error}"));
        }
        self.drag = None;
        self.edited();
        if shown {
            self.show_page(page);
        }
        // A page deleted again, or one that was added and is taken back.
        self.leave_removed_page();
        self.rasters.clear();
        let masks = self.current_page().is_some_and(|page| {
            let mut travelled = self.history.travelled().iter();
            travelled.any(|&id| page.layer(id).is_some_and(|layer| layer.mask.is_some()))
        });
        if masks || self.history.restructured() || self.history.reshaped() {
            self.reorder_tree();
        }
        // A removal made again leaves nothing to show.
        let shown = self.current_page().map_or_else(Vec::new, |page| {
            let ids = self.history.travelled().iter().copied();
            outermost(
                page,
                &ids.filter(|&id| page.layer(id).is_some())
                    .collect::<Vec<_>>(),
            )
        });
        for &id in &shown {
            if let Some(layer) = self
                .document
                .as_ref()
                .and_then(|document| document.pages.get(self.page)?.layer(id))
            {
                layers::refresh(&mut self.tree, layer);
            }
        }
        self.rebuild();
        self.choose(shown);
        layers::follow(&mut self.tree, &self.selection, tx);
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

    /// Starts fetching the fonts the document names that this machine does not have, cached
    /// under `cache`, calling `waker` as they arrive.
    pub fn connect(&mut self, cache: Option<PathBuf>, download: bool, waker: Waker) {
        self.exports.waker = Some(waker.clone());
        self.web_fonts.connect(cache, download, waker);
        if let Some(scene) = &self.scene {
            self.web_fonts
                .want(scene.notes.missing_fonts.keys().cloned());
        }
    }

    /// Takes in the fonts that have arrived, what a finished export says, and what components
    /// edited since show in their instances.
    pub fn poll(&mut self, _now: f64, tx: &mut Tx) -> bool {
        let followed = self.follow_components(tx);
        let arrived = self.web_fonts.receive();
        if arrived {
            self.rebuild();
        }
        self.collect_export() || arrived || followed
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
    editor.dark.set(editor.theme.dark(cx.system_dark()));
    let t = editor.tokens();
    let mut overlays = Vec::new();
    let window = col()
        .size(width, height)
        .fill(t.panel)
        // Each press begins another step of the history, and so does committing a field.
        .on_any_press(|editor: &mut Editor, _, _, _| editor.history.seal())
        .on_key_preview(|editor: &mut Editor, event, tx| {
            if matches!(event.key, Key::Enter | Key::Tab) {
                editor.history.seal();
            }
            if matches!(event.key, Key::Escape) && editor.writing.is_some() {
                editor.stop_writing();
                tx.blur();
                return true;
            }
            // Ahead of the tree, which would move among its rows and select them without saying
            // so.
            if editor.leaving.is_none()
                && tx.focus_within("layers")
                && (editor.arrow_key(event, tx)
                    || editor.arrange_key(event, tx)
                    || editor.restack_key(event))
            {
                return true;
            }
            let all = matches!(event.key, Key::Command('a'))
                && !tx.text_focused()
                && editor.leaving.is_none();
            if all {
                editor.select_siblings(tx);
            }
            all
        })
        .on_drop_files(|editor: &mut Editor, paths, _| {
            if let Some(path) = paths.first() {
                editor.request_open(path.clone());
            }
        })
        .child(
            row()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .child(editor.nav(&mut overlays))
                .child(upright(t.border))
                .child(editor.sidebar(&mut overlays))
                .child(upright(t.border))
                .child(editor.stage(&mut overlays))
                .child(upright(t.border))
                .child(editor.right_sidebar(&mut overlays)),
        )
        .children(leave::dialog(editor));
    root(window, overlays)
}
