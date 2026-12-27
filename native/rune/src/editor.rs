//! The editor window's canvas: one opened document, the view of its page, the selection, and
//! what the pointer and keys do with them.

use std::path::{Path, PathBuf};

use open_pencil_native_model::{
    document::{Document, Page},
    view::{View, corners, hit_test, page_bounds},
};
use rune::{
    Color, Cx, Drag, El, FileDialogOptions, Key, KeyEvent, Live, MagnifyEvent, Phase,
    PointerButton, Shape, StrokeStyle, TextStyle, Tx, WheelEvent, canvas, el, text,
};

use crate::scene::{Rasters, Scene};

const BACKGROUND: Color = Color {
    r: 0.0123,
    g: 0.0123,
    b: 0.0123,
    a: 1.0,
};
/// The selection's blue, `#0d99ff`, in linear light.
const SELECTION: Color = Color {
    r: 0.004,
    g: 0.3185,
    b: 1.0,
    a: 1.0,
};
const STATUS_TEXT: Color = Color {
    r: 0.35,
    g: 0.35,
    b: 0.35,
    a: 1.0,
};
const HANDLE_SIZE: f32 = 7.0;
/// A press that travels less than this, in window points, selects without moving anything.
const DRAG_THRESHOLD: f32 = 4.0;
const ZOOM_STEP: f32 = 1.25;
/// Wheel travel, in points, that doubles or halves the zoom with Ctrl held.
const WHEEL_PER_DOUBLING: f32 = 200.0;
/// The finest rasterized paints get, in pixels per page unit.
const MAX_RESOLUTION: f64 = 4.0;

/// What a primary or middle drag is doing.
#[derive(Debug, Clone, Copy)]
struct Dragging {
    /// The layer it moves; none pans the view.
    layer: Option<u32>,
    /// The travel since the press that has been applied.
    applied: [f32; 2],
    /// The pointer has left the press by more than the threshold.
    moved: bool,
}

pub struct Editor {
    document: Option<Document>,
    path: Option<PathBuf>,
    page: usize,
    selected: Option<u32>,
    view: View,
    /// The canvas's size: the window's as asked for, then as laid out.
    size: [f32; 2],
    /// The page stays fitted as the window changes size, until the view is panned or zoomed.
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
}

impl Editor {
    #[must_use]
    pub fn new(path: Option<&Path>, size: (f32, f32)) -> Self {
        let mut editor = Self {
            document: None,
            path: None,
            page: 0,
            selected: None,
            view: View::default(),
            size: size.into(),
            fitted: false,
            scene: None,
            rasters: Rasters::new(),
            resolution: 1.0,
            drag: None,
            space: false,
            error: None,
            camera_offset: Live::new([0.0; 2]),
            camera_zoom: Live::new(1.0),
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
                self.show_page(0);
            }
            Err(error) => self.error = Some(format!("{}: {error}", path.display())),
        }
    }

    /// Turns to the page at `position`, read now if it was not yet, and fits it in the canvas.
    fn show_page(&mut self, position: usize) {
        let Some(document) = &mut self.document else {
            return;
        };
        if position >= document.pages.len() {
            return;
        }
        if let Err(error) = document.load_page(position) {
            self.error = Some(error.to_string());
            return;
        }
        self.page = position;
        self.selected = None;
        self.drag = None;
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

    fn rebuild(&mut self) {
        let Some(page) = self
            .document
            .as_ref()
            .and_then(|document| document.pages.get(self.page))
        else {
            return;
        };
        self.scene = Some(Scene::build(page, self.resolution, &mut self.rasters));
    }

    /// Rasterizes paints anew once the zoom passes what their images resolve.
    fn follow_zoom(&mut self) {
        let resolution = f64::from(self.view.zoom)
            .log2()
            .ceil()
            .exp2()
            .clamp(1.0, MAX_RESOLUTION);
        if (resolution - self.resolution).abs() > f64::EPSILON {
            self.resolution = resolution;
            self.rasters.clear();
            self.rebuild();
        }
    }

    fn fit(&mut self) {
        self.fitted = true;
        if let Some(bounds) = self.current_page().and_then(page_bounds) {
            self.view = View::fit(bounds, self.size);
            self.follow_zoom();
        }
    }

    fn laid_out(&mut self, [_, _, width, height]: [f32; 4]) {
        self.size = [width, height];
        if self.fitted {
            self.fit();
        }
    }

    fn zoom_at(&mut self, anchor: [f32; 2], factor: f32) {
        self.fitted = false;
        self.view.zoom_at(anchor, factor);
        self.follow_zoom();
    }

    fn zoom_about_center(&mut self, factor: f32) {
        self.zoom_at([self.size[0] / 2.0, self.size[1] / 2.0], factor);
    }

    fn pan(&mut self, dx: f32, dy: f32) {
        self.fitted = false;
        self.view.pan = [self.view.pan[0] + dx, self.view.pan[1] + dy];
    }

    fn wheel(&mut self, event: WheelEvent) -> bool {
        if event.mods.cmd || event.mods.ctrl {
            self.zoom_at([event.x, event.y], (event.dy / WHEEL_PER_DOUBLING).exp2());
        } else {
            self.pan(event.dx, event.dy);
        }
        true
    }

    fn magnify(&mut self, event: MagnifyEvent) -> bool {
        self.zoom_at([event.x, event.y], 1.0 + event.delta);
        true
    }

    fn drag(&mut self, gesture: &Drag, button: PointerButton) {
        match gesture.phase {
            Phase::Down => {
                let panning = button == PointerButton::Middle || self.space;
                let layer = if panning {
                    None
                } else {
                    let point = self.view.to_page([gesture.x, gesture.y]);
                    self.selected = self.current_page().and_then(|page| hit_test(page, point));
                    self.selected
                };
                self.drag = Some(Dragging {
                    layer,
                    applied: [0.0; 2],
                    moved: false,
                });
            }
            Phase::Move | Phase::Up => {
                let Some(mut drag) = self.drag else {
                    return;
                };
                drag.moved |= gesture.dx.hypot(gesture.dy) >= DRAG_THRESHOLD;
                if drag.moved {
                    let [dx, dy] = [gesture.dx - drag.applied[0], gesture.dy - drag.applied[1]];
                    drag.applied = [gesture.dx, gesture.dy];
                    match drag.layer {
                        Some(id) => self.move_layer(id, dx, dy),
                        None => self.pan(dx, dy),
                    }
                }
                self.drag = (gesture.phase == Phase::Move).then_some(drag);
            }
        }
    }

    /// Moves a layer by a travel in window points.
    fn move_layer(&mut self, id: u32, dx: f32, dy: f32) {
        if dx == 0.0 && dy == 0.0 {
            return;
        }
        let zoom = self.view.zoom;
        if let Some(page) = self
            .document
            .as_mut()
            .and_then(|document| document.pages.get_mut(self.page))
        {
            page.translate(id, f64::from(dx / zoom), f64::from(dy / zoom));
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

    /// The window's keys, heard before anything focused.
    pub fn key_down(&mut self, event: &KeyEvent, tx: &mut Tx) -> bool {
        match &event.key {
            Key::Command('o') => Self::pick_file(tx),
            Key::Command('=' | '+') => self.zoom_about_center(ZOOM_STEP),
            Key::Command('-') => self.zoom_about_center(1.0 / ZOOM_STEP),
            Key::Command('0') => self.zoom_about_center(1.0 / self.view.zoom),
            Key::Text(key) if key == " " => self.space = true,
            Key::Text(key) if event.mods.shift && (key == "1" || key == "!") => self.fit(),
            Key::PageDown => self.show_page(self.page + 1),
            Key::PageUp => self.show_page(self.page.saturating_sub(1)),
            Key::Escape => self.selected = None,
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

    /// The selected layer's box and corner handles, in window points.
    fn selection(&self) -> Option<Shape> {
        let (layer, to_page) = self.current_page()?.with_world(self.selected?)?;
        let to_window = self.view.transform([0.0, 0.0]).then_after(&to_page);
        #[expect(clippy::cast_possible_truncation, reason = "window points")]
        let points = corners(layer, &to_window).map(|(x, y)| [x as f32, y as f32]);
        let mut outline = rune::Path::new().move_to(points[0]);
        for point in &points[1..] {
            outline = outline.line_to(*point);
        }
        let mut shape =
            Shape::new().stroke_path_styled(&outline.close(), 1.5, &StrokeStyle::new(), SELECTION);
        for [x, y] in points {
            let half = HANDLE_SIZE / 2.0;
            shape = shape
                .rect([x - half, y - half, HANDLE_SIZE, HANDLE_SIZE], SELECTION)
                .rect(
                    [
                        x - half + 1.0,
                        y - half + 1.0,
                        HANDLE_SIZE - 2.0,
                        HANDLE_SIZE - 2.0,
                    ],
                    Color {
                        r: 1.0,
                        g: 1.0,
                        b: 1.0,
                        a: 1.0,
                    },
                );
        }
        Some(shape)
    }

    fn status(&self) -> String {
        if let Some(error) = &self.error {
            return error.clone();
        }
        let Some(document) = &self.document else {
            return "Open a .fig file with Ctrl+O, or drop one on the window".to_owned();
        };
        let file = self
            .path
            .as_deref()
            .and_then(Path::file_name)
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned());
        let name = document
            .pages
            .get(self.page)
            .map_or("", |page| page.name.as_str());
        let mut status = format!(
            "{file}  ·  {name} ({} of {})  ·  {:.0}%",
            self.page + 1,
            document.pages.len(),
            self.view.zoom * 100.0
        );
        if let Some((layer, _)) = self
            .selected
            .and_then(|id| self.current_page()?.with_world(id))
        {
            status.push_str(&format!("  ·  {}", layer.name));
        }
        status
    }
}

/// The canvas over the whole window, with the page under its camera and the status line.
pub fn view(editor: &Editor, cx: &mut Cx<Editor>) -> El {
    let (width, height) = cx.window_size();
    let mut root = el()
        .size(width, height)
        .fill(BACKGROUND)
        .on_layout(Editor::laid_out)
        .on_wheel(|editor: &mut Editor, event, _| editor.wheel(event))
        .on_magnify(|editor: &mut Editor, event, _| editor.magnify(event))
        .pointer_buttons([PointerButton::Middle])
        .on_drag(|editor: &mut Editor, gesture, tx| editor.drag(gesture, tx.button()))
        .on_drop_files(|editor: &mut Editor, paths, _| {
            if let Some(path) = paths.first() {
                editor.open(path);
            }
        });
    if let Some(scene) = &editor.scene {
        let zoom = editor.view.zoom;
        editor
            .camera_offset
            .snap([0, 1].map(|i| editor.view.pan[i] + zoom * scene.origin[i]));
        editor.camera_zoom.snap(zoom);
        root = root.child(
            el().absolute(0.0, 0.0)
                .size(scene.size.0, scene.size.1)
                .origin(0.0, 0.0)
                .live_offset(&editor.camera_offset)
                .live_scale(&editor.camera_zoom)
                .children(scene.elements()),
        );
    }
    if let Some(shape) = editor.selection() {
        root = root.child(canvas(shape).size(width, height).absolute(0.0, 0.0));
    }
    // Backed so it reads over a page panned or zoomed under it.
    root.child(
        el().absolute(6.0, height - 28.0)
            .px(6.0)
            .py(4.0)
            .radius(4.0)
            .fill(BACKGROUND)
            .child(
                text(editor.status())
                    .font(TextStyle::new(12.0, 400.0))
                    .color(STATUS_TEXT),
            ),
    )
}
