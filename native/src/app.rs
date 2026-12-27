//! The editor window: a menu bar, the layer tree, the canvas, and the properties of the selected
//! layer, over one opened document.

use std::path::{Path, PathBuf};

use eframe::egui::{
    self, Color32, Key, Modifiers, Panel, PointerButton, Pos2, Rect, RichText, Sense,
    collapsing_header::CollapsingState,
};

use crate::{
    canvas::{self, View},
    document::{Document, Layer, Page},
    paint::{Fill, GradientKind, Rgba},
};

const SELECTION: Color32 = Color32::from_rgb(0x0d, 0x99, 0xff);
const CANVAS_BACKGROUND: Color32 = Color32::from_rgb(0x1e, 0x1e, 0x1e);
const SIDE_PANEL_WIDTH: f32 = 260.0;
const FIT_MARGIN: f32 = 0.9;
const FIT_MAX_ZOOM: f32 = 4.0;
const ZOOM_STEP: f32 = 1.25;
const SCROLL_PAN_SPEED: f32 = 1.0;

/// What the layer tree asks of the document after it has drawn.
enum TreeAction {
    Select(u32),
    ToggleVisible(u32),
}

pub struct App {
    document: Option<Document>,
    path: Option<PathBuf>,
    page: usize,
    selected: Option<u32>,
    /// The selection came from the canvas, so the tree opens its ancestors and scrolls to it.
    reveal: bool,
    view: View,
    fit_pending: bool,
    drag_target: Option<u32>,
    error: Option<String>,
}

impl App {
    #[must_use]
    pub fn new(path: Option<&Path>) -> Self {
        let mut app = Self {
            document: None,
            path: None,
            page: 0,
            selected: None,
            reveal: false,
            view: View::default(),
            fit_pending: false,
            drag_target: None,
            error: None,
        };
        if let Some(path) = path {
            app.open(path);
        }
        app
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
                self.page = 0;
                self.selected = None;
                self.fit_pending = true;
                self.error = None;
            }
            Err(error) => self.error = Some(format!("{}: {error}", path.display())),
        }
    }

    fn pick_file(&mut self) {
        if let Some(path) = rfd::FileDialog::new()
            .add_filter("Figma file", &["fig"])
            .pick_file()
        {
            self.open(&path);
        }
    }

    fn current_page(&self) -> Option<&Page> {
        self.document.as_ref()?.pages.get(self.page)
    }

    fn current_page_mut(&mut self) -> Option<&mut Page> {
        self.document.as_mut()?.pages.get_mut(self.page)
    }

    fn menu_bar(&mut self, ui: &mut egui::Ui) {
        egui::MenuBar::new().ui(ui, |ui| {
            ui.menu_button("File", |ui| {
                if ui.button("Open…").clicked() {
                    ui.close();
                    self.pick_file();
                }
            });
            ui.menu_button("View", |ui| {
                if ui.button("Zoom to fit").clicked() {
                    self.fit_pending = true;
                    ui.close();
                }
                if ui.button("Zoom to 100%").clicked() {
                    self.view.zoom = 1.0;
                    ui.close();
                }
            });
        });
    }

    fn tree_panel(&mut self, ui: &mut egui::Ui) {
        let Some(document) = &self.document else {
            return;
        };
        ui.add_space(4.0);
        ui.label(RichText::new("Pages").strong());
        let mut next_page = self.page;
        let current = document
            .pages
            .get(self.page)
            .map_or("", |page| page.name.as_str());
        egui::ComboBox::from_id_salt("pages")
            .selected_text(current)
            .width(ui.available_width())
            .show_ui(ui, |ui| {
                for (position, page) in document.pages.iter().enumerate() {
                    ui.selectable_value(&mut next_page, position, &page.name);
                }
            });
        ui.separator();
        ui.label(RichText::new("Layers").strong());
        let mut actions = Vec::new();
        if let Some(page) = document.pages.get(self.page) {
            let open_ids: Vec<u32> = match (self.selected, self.reveal) {
                (Some(id), true) => ancestors(page, id),
                _ => Vec::new(),
            };
            egui::ScrollArea::both().auto_shrink(false).show(ui, |ui| {
                for layer in page.layers.iter().rev() {
                    layer_row(
                        ui,
                        layer,
                        self.selected,
                        &open_ids,
                        self.reveal,
                        &mut actions,
                    );
                }
            });
        }
        self.reveal = false;
        if next_page != self.page {
            let loaded = self
                .document
                .as_mut()
                .map_or(Ok(()), |document| document.load_page(next_page));
            match loaded {
                Ok(()) => {
                    self.page = next_page;
                    self.selected = None;
                    self.fit_pending = true;
                }
                Err(error) => self.error = Some(error.to_string()),
            }
        }
        for action in actions {
            match action {
                TreeAction::Select(id) => self.selected = Some(id),
                TreeAction::ToggleVisible(id) => {
                    if let Some(layer) = self.current_page_mut().and_then(|p| p.find_mut(id)) {
                        layer.visible = !layer.visible;
                    }
                }
            }
        }
    }

    fn properties_panel(&mut self, ui: &mut egui::Ui) {
        ui.add_space(4.0);
        ui.label(RichText::new("Properties").strong());
        ui.separator();
        let Some(id) = self.selected else {
            ui.weak("Select a layer.");
            return;
        };
        let Some(layer) = self.current_page_mut().and_then(|page| page.find_mut(id)) else {
            return;
        };
        properties(ui, layer);
    }

    fn canvas(&mut self, ui: &mut egui::Ui) {
        let (response, painter) = ui.allocate_painter(ui.available_size(), Sense::click_and_drag());
        let rect = response.rect;
        painter.rect_filled(rect, 0.0, CANVAS_BACKGROUND);
        let painter = painter.with_clip_rect(rect);

        if self.document.is_none() {
            painter.text(
                rect.center(),
                egui::Align2::CENTER_CENTER,
                "Open a .fig file with Ctrl+O, or drop one here.",
                egui::FontId::proportional(16.0),
                Color32::GRAY,
            );
            return;
        }

        if self.fit_pending {
            self.fit_pending = false;
            if let Some(bounds) = self.current_page().and_then(canvas::page_bounds) {
                let zoom = (rect.width() / bounds.width()).min(rect.height() / bounds.height())
                    * FIT_MARGIN;
                self.view.zoom = zoom.clamp(0.01, FIT_MAX_ZOOM);
                self.view.pan = rect.size() / 2.0 - bounds.center().to_vec2() * self.view.zoom;
            }
        }

        self.navigate(ui, &response, rect);
        self.interact(ui, &response, rect);

        let to_screen = self.view.screen_transform(rect.min);
        if let Some(page) = self.current_page() {
            canvas::paint_page(&painter, page, &to_screen);
            if let Some((layer, world)) = self
                .selected
                .and_then(|id| page.with_world(id))
                .map(|(layer, local)| (layer, to_screen.then_after(&local)))
            {
                canvas::paint_selection(&painter, layer, &world, SELECTION);
            }
        }
    }

    /// Pans and zooms from the wheel, a pinch, the middle button, or space with a drag.
    fn navigate(&mut self, ui: &egui::Ui, response: &egui::Response, rect: Rect) {
        let (zoom, scroll, pointer, space) = ui.input(|i| {
            (
                i.zoom_delta(),
                i.smooth_scroll_delta,
                i.pointer.hover_pos(),
                i.key_down(Key::Space),
            )
        });
        if response.hovered()
            && let Some(pointer) = pointer
        {
            if (zoom - 1.0).abs() > f32::EPSILON {
                self.view.zoom_at(rect.min, pointer, zoom);
            } else {
                self.view.pan += scroll * SCROLL_PAN_SPEED;
            }
        }
        let panning = response.dragged_by(PointerButton::Middle)
            || (space && response.dragged_by(PointerButton::Primary));
        if panning {
            self.view.pan += response.drag_delta();
        }
    }

    /// Selects on click and moves the layer under a drag that starts on one.
    fn interact(&mut self, ui: &egui::Ui, response: &egui::Response, rect: Rect) {
        if ui.input(|i| i.key_down(Key::Space)) {
            return;
        }
        let (origin, pan, zoom) = (rect.min, self.view.pan, self.view.zoom);
        let to_page = move |p: Pos2| -> (f64, f64) {
            let local = (p - origin - pan) / zoom;
            (f64::from(local.x), f64::from(local.y))
        };
        let hit_at = |app: &Self, p: Pos2| {
            let (x, y) = to_page(p);
            app.current_page()
                .and_then(|page| canvas::hit_test(page, x, y))
        };
        if response.drag_started_by(PointerButton::Primary) {
            self.drag_target = response
                .interact_pointer_pos()
                .and_then(|p| hit_at(self, p));
            if let Some(id) = self.drag_target {
                self.selected = Some(id);
                self.reveal = true;
            }
        }
        if response.dragged_by(PointerButton::Primary) {
            match self.drag_target {
                Some(id) => {
                    let delta = response.drag_delta() / self.view.zoom;
                    if let Some(page) = self.current_page_mut() {
                        page.translate(id, f64::from(delta.x), f64::from(delta.y));
                    }
                }
                None => self.view.pan += response.drag_delta(),
            }
        }
        if response.drag_stopped() {
            self.drag_target = None;
        }
        if response.clicked_by(PointerButton::Primary) {
            self.selected = response
                .interact_pointer_pos()
                .and_then(|p| hit_at(self, p));
            self.reveal = self.selected.is_some();
        }
    }

    fn take_dropped_file(&mut self, ctx: &egui::Context) {
        let dropped = ctx.input(|i| i.raw.dropped_files.first().map(|f| f.path().to_path_buf()));
        if let Some(path) = dropped {
            self.open(&path);
        }
    }
}

impl eframe::App for App {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        if ctx.input_mut(|i| i.consume_key(Modifiers::COMMAND, Key::O)) {
            self.pick_file();
        }
        if ctx.input_mut(|i| i.consume_key(Modifiers::SHIFT, Key::Num1)) {
            self.fit_pending = true;
        }
        if ctx.input_mut(|i| i.consume_key(Modifiers::COMMAND, Key::Equals)) {
            let center = self.view.pan;
            self.view.zoom = (self.view.zoom * ZOOM_STEP).min(256.0);
            self.view.pan = center;
        }
        if ctx.input_mut(|i| i.consume_key(Modifiers::COMMAND, Key::Minus)) {
            self.view.zoom = (self.view.zoom / ZOOM_STEP).max(0.01);
        }
        self.take_dropped_file(&ctx);

        Panel::top("menu").show(ui, |ui| self.menu_bar(ui));
        Panel::bottom("status").show(ui, |ui| {
            ui.horizontal(|ui| {
                if let Some(error) = &self.error {
                    ui.colored_label(Color32::LIGHT_RED, error);
                } else if let Some(path) = &self.path {
                    ui.label(path.display().to_string());
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(format!("{:.0}%", self.view.zoom * 100.0));
                });
            });
        });
        Panel::left("tree")
            .default_size(SIDE_PANEL_WIDTH)
            .show(ui, |ui| self.tree_panel(ui));
        Panel::right("properties")
            .default_size(SIDE_PANEL_WIDTH)
            .show(ui, |ui| self.properties_panel(ui));
        egui::CentralPanel::default()
            .frame(egui::Frame::NONE)
            .show(ui, |ui| self.canvas(ui));
    }
}

/// The layer ids from the page's top down to, not including, `id`.
fn ancestors(page: &Page, id: u32) -> Vec<u32> {
    fn walk(layers: &[Layer], id: u32, path: &mut Vec<u32>) -> bool {
        for layer in layers {
            if layer.id == id {
                return true;
            }
            path.push(layer.id);
            if walk(&layer.children, id, path) {
                return true;
            }
            path.pop();
        }
        false
    }
    let mut path = Vec::new();
    walk(&page.layers, id, &mut path);
    path
}

fn layer_row(
    ui: &mut egui::Ui,
    layer: &Layer,
    selected: Option<u32>,
    open_ids: &[u32],
    reveal: bool,
    actions: &mut Vec<TreeAction>,
) {
    let is_selected = selected == Some(layer.id);
    let label = if layer.name.is_empty() {
        layer.kind.as_str()
    } else {
        layer.name.as_str()
    };
    let mut row = |ui: &mut egui::Ui| {
        let eye = if layer.visible { "👁" } else { "–" };
        if ui.small_button(eye).clicked() {
            actions.push(TreeAction::ToggleVisible(layer.id));
        }
        let text = if layer.visible {
            RichText::new(label)
        } else {
            RichText::new(label).weak()
        };
        let response = ui.selectable_label(is_selected, text);
        if response.clicked() {
            actions.push(TreeAction::Select(layer.id));
        }
        if is_selected && reveal {
            response.scroll_to_me(Some(egui::Align::Center));
        }
    };
    if layer.children.is_empty() {
        ui.horizontal(|ui| {
            ui.add_space(ui.spacing().indent);
            row(ui);
        });
        return;
    }
    let id = ui.make_persistent_id(("layer", layer.id));
    let mut state = CollapsingState::load_with_default_open(ui.ctx(), id, false);
    if open_ids.contains(&layer.id) {
        state.set_open(true);
    }
    state.show_header(ui, row).body(|ui| {
        for child in layer.children.iter().rev() {
            layer_row(ui, child, selected, open_ids, reveal, actions);
        }
    });
}

fn properties(ui: &mut egui::Ui, layer: &mut Layer) {
    ui.text_edit_singleline(&mut layer.name);
    ui.weak(&layer.kind);
    ui.add_space(6.0);
    egui::Grid::new("geometry").num_columns(4).show(ui, |ui| {
        ui.label("X");
        ui.add(egui::DragValue::new(&mut layer.transform.tx).speed(1.0));
        ui.label("Y");
        ui.add(egui::DragValue::new(&mut layer.transform.ty).speed(1.0));
        ui.end_row();
        ui.label("W");
        ui.add(
            egui::DragValue::new(&mut layer.size[0])
                .speed(1.0)
                .range(0.0..=f64::MAX),
        );
        ui.label("H");
        ui.add(
            egui::DragValue::new(&mut layer.size[1])
                .speed(1.0)
                .range(0.0..=f64::MAX),
        );
        ui.end_row();
    });
    ui.horizontal(|ui| {
        ui.label("Opacity");
        ui.add(egui::Slider::new(&mut layer.opacity, 0.0..=1.0));
    });
    ui.checkbox(&mut layer.visible, "Visible");
    if layer.shape != crate::document::Shape::None
        && layer.shape != crate::document::Shape::Outlines
    {
        ui.horizontal(|ui| {
            ui.label("Radius");
            let mut radius = layer.corner_radii[0];
            if ui
                .add(
                    egui::DragValue::new(&mut radius)
                        .speed(0.5)
                        .range(0.0..=f32::MAX),
                )
                .changed()
            {
                layer.corner_radii = [radius; 4];
            }
        });
    }
    paints(ui, "Fill", &mut layer.fills);
    paints(ui, "Stroke", &mut layer.strokes);
    if !layer.strokes.is_empty() {
        ui.horizontal(|ui| {
            ui.label("Weight");
            ui.add(
                egui::DragValue::new(&mut layer.stroke_weight)
                    .speed(0.1)
                    .range(0.0..=f32::MAX),
            );
        });
    }
    if let Some(text) = &mut layer.text {
        ui.add_space(6.0);
        ui.label(RichText::new("Text").strong());
        ui.add(egui::TextEdit::multiline(&mut text.characters).desired_rows(3));
        ui.horizontal(|ui| {
            ui.label("Size");
            ui.add(
                egui::DragValue::new(&mut text.size)
                    .speed(0.5)
                    .range(1.0..=f32::MAX),
            );
        });
    }
}

fn paints(ui: &mut egui::Ui, title: &str, paints: &mut [Fill]) {
    if paints.is_empty() {
        return;
    }
    ui.add_space(6.0);
    ui.label(RichText::new(title).strong());
    for paint in paints {
        match paint {
            Fill::Solid(Rgba(color)) => {
                let mut rgba = Color32::from_rgba_unmultiplied(
                    byte(color[0]),
                    byte(color[1]),
                    byte(color[2]),
                    byte(color[3]),
                );
                if ui.color_edit_button_srgba(&mut rgba).changed() {
                    let [r, g, b, a] = rgba.to_srgba_unmultiplied();
                    *color = [r, g, b, a].map(|v| f32::from(v) / 255.0);
                }
            }
            Fill::Gradient { kind, .. } => {
                ui.label(match kind {
                    GradientKind::Linear => "Linear gradient",
                    GradientKind::Radial => "Radial gradient",
                    GradientKind::Angular => "Angular gradient",
                    GradientKind::Diamond => "Diamond gradient",
                });
            }
            Fill::Image(image) => {
                let [width, height] = image.bitmap.size();
                ui.label(format!("Image, {width} \u{d7} {height}"));
            }
            Fill::Approximate(_) => {
                ui.label("Pattern or missing image");
            }
        }
    }
}

fn byte(v: f32) -> u8 {
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "clamped to 0..=255"
    )]
    {
        (v.clamp(0.0, 1.0) * 255.0).round() as u8
    }
}
