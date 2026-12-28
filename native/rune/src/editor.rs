//! The editor window: a toolbar, the pages and layer tree, the canvas, and the properties of the
//! selected layer, over one opened document.

mod canvas;
mod inspector;
mod layers;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};

use open_pencil_native_model::{
    document::{Document, Layer, Page},
    view::View,
};
use rune::{
    Color, Cx, El, FileDialogOptions, Key, KeyEvent, Live, TextStyle, Tx, col, el, row, text,
};
use rune_kit_core::{Button, ButtonVariant, Kit, TreeModel};

use crate::scene::{Rasters, Scene};
use canvas::Dragging;
use inspector::Inspector;

const LAYERS_WIDTH: f32 = 240.0;
const INSPECTOR_WIDTH: f32 = 260.0;
const TOOLBAR_HEIGHT: f32 = 40.0;
const STATUS_HEIGHT: f32 = 24.0;
const ZOOM_STEP: f32 = 1.25;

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
    /// Pixels per page unit of `rasters`.
    resolution: f64,
    drag: Option<Dragging>,
    space: bool,
    error: Option<String>,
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
            resolution: 1.0,
            drag: None,
            space: false,
            error: None,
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
            for (cause, count) in &scene.notes.0 {
                eprintln!("{count:>5}  {cause}");
            }
        }
    }

    fn current_page(&self) -> Option<&Page> {
        self.document.as_ref()?.pages.get(self.page)
    }

    fn current_page_mut(&mut self) -> Option<&mut Page> {
        self.document.as_mut()?.pages.get_mut(self.page)
    }

    fn selected_layer(&self) -> Option<&Layer> {
        let (layer, _) = self.current_page()?.with_world(self.selected?)?;
        Some(layer)
    }

    fn select(&mut self, id: Option<u32>) {
        self.selected = id;
        self.inspect();
    }

    fn set_visible(&mut self, id: u32, visible: bool) {
        if let Some(layer) = self.current_page_mut().and_then(|page| page.find_mut(id)) {
            layer.visible = visible;
            layers::set_visible(&mut self.tree, id, visible);
            self.rebuild();
        }
    }

    fn pick_file(tx: &mut Tx) {
        let options = FileDialogOptions {
            filters: vec![("Figma file".to_owned(), vec!["fig".to_owned()])],
            ..FileDialogOptions::default()
        };
        tx.open_file(options, |editor: &mut Self, answer, _| match answer {
            Ok(Some(path)) => editor.open(&path),
            Ok(None) => {}
            Err(error) => editor.error = Some(format!("Open dialog: {error:?}")),
        });
    }

    /// The window's keys that nothing focused has taken.
    pub fn key_down(&mut self, event: &KeyEvent, tx: &mut Tx) -> bool {
        // A field being typed in keeps everything but shortcuts.
        if tx.text_focused() && !matches!(event.key, Key::Command(_)) {
            return false;
        }
        match &event.key {
            Key::Command('o') => Self::pick_file(tx),
            Key::Command('=' | '+') => self.zoom_about_center(ZOOM_STEP),
            Key::Command('-') => self.zoom_about_center(1.0 / ZOOM_STEP),
            Key::Command('0') => self.zoom_to_actual_size(),
            Key::Text(key) if key == " " => self.space = true,
            Key::Text(key) if event.mods.shift && (key == "1" || key == "!") => self.fit(),
            Key::PageDown => self.show_page(self.page + 1),
            Key::PageUp => self.show_page(self.page.saturating_sub(1)),
            Key::Escape => {
                self.tree.clear_selection();
                self.select(None);
            }
            _ => return false,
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
        let message = match (&self.error, &self.path) {
            (Some(error), _) => error.clone(),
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

pub fn view(editor: &Editor, cx: &mut Cx<Editor>) -> El {
    let (width, height) = cx.window_size();
    let border = editor.kit.c.border_weak;
    let rule = || el().w_full().h(1.0).fill(border);
    col()
        .size(width, height)
        .fill(editor.kit.c.bg_base)
        .on_drop_files(|editor: &mut Editor, paths, _| {
            if let Some(path) = paths.first() {
                editor.open(path);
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
}
