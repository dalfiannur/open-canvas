//! The canvas: the page under its camera, the selection over it, and what the pointer does with
//! them.

use open_pencil_native_model::{
    history::Property,
    layout::{Direction, drop_cell, drop_index, flow_of},
    view::{View, corners, drags_selection, hit_test, page_bounds},
};
use rune::{
    Color, Drag, El, MagnifyEvent, Phase, PointerButton, Shape, StrokeStyle, Tx, WheelEvent,
    canvas, el,
};

use super::{Editor, layers, resize::Grip};
use crate::scene::Scene;

const BACKGROUND: Color = Color {
    r: 0.0123,
    g: 0.0123,
    b: 0.0123,
    a: 1.0,
};
/// The selection's blue, `#0d99ff`, in linear light.
const SELECTION: Color = Color {
    r: 0.004,
    g: 0.318_5,
    b: 1.0,
    a: 1.0,
};
const HANDLE_SIZE: f32 = 7.0;
/// A press that travels less than this, in window points, selects without moving anything.
const DRAG_THRESHOLD: f32 = 4.0;
/// Wheel travel, in points, that doubles or halves the zoom with Ctrl held.
const WHEEL_PER_DOUBLING: f32 = 200.0;
/// The finest rasterized paints get, in pixels per page unit.
const MAX_RESOLUTION: f64 = 4.0;

/// What a primary or middle drag is doing.
#[derive(Debug, Clone, Copy)]
pub(super) struct Dragging {
    /// The layer the drag moves, or resizes by `grip`; none pans.
    layer: Option<u32>,
    /// The resize handle the drag holds.
    grip: Option<Grip>,
    /// What a press that does not travel selects, where it kept the selection to drag it.
    click: Option<u32>,
    /// How much of the gesture's travel has been applied.
    applied: [f32; 2],
    moved: bool,
}

impl Editor {
    /// Builds the page again at the resolution its paints are rasterized at.
    pub(super) fn rebuild(&mut self) {
        let Some(page) = self
            .document
            .as_ref()
            .and_then(|document| document.pages.get(self.page))
        else {
            self.scene = None;
            return;
        };
        let scene = Scene::build(page, self.resolution, &mut self.rasters, &self.web_fonts);
        self.web_fonts
            .want(scene.notes.missing_fonts.keys().cloned());
        self.scene = Some(scene);
    }

    /// Rasterizes paints again when the zoom crosses a power of two.
    fn follow_zoom(&mut self) {
        let wanted = f64::from(self.view.zoom)
            .log2()
            .ceil()
            .exp2()
            .clamp(1.0, MAX_RESOLUTION);
        if (wanted - self.resolution).abs() > f64::EPSILON {
            self.resolution = wanted;
            self.rasters.clear();
            self.rebuild();
        }
    }

    pub(super) fn fit(&mut self) {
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

    pub(super) fn zoom_about_center(&mut self, factor: f32) {
        self.zoom_at([self.size[0] / 2.0, self.size[1] / 2.0], factor);
    }

    pub(super) fn zoom_to_actual_size(&mut self) {
        self.zoom_about_center(1.0 / self.view.zoom);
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

    fn drag(&mut self, gesture: &Drag, button: PointerButton, tx: &mut Tx) {
        match gesture.phase {
            Phase::Down => {
                // Keys go to the canvas again, not to the field or tree used last.
                tx.blur();
                let panning = button == PointerButton::Middle || self.space;
                let pointer = [gesture.x, gesture.y];
                let grip = self.grip(pointer).filter(|_| !panning);
                let (layer, click) = if panning {
                    (None, None)
                } else if grip.is_some() {
                    // A press on a handle that stays put selects what is under it.
                    (
                        self.selected,
                        self.hit(pointer).filter(|&hit| Some(hit) != self.selected),
                    )
                } else {
                    self.press(pointer, tx)
                };
                self.drag = Some(Dragging {
                    layer,
                    grip,
                    click,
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
                    match (drag.layer, drag.grip) {
                        // A handle goes by its whole travel, from the layer as it was.
                        (Some(id), Some(grip)) => {
                            self.resize_layer(id, grip, [gesture.dx, gesture.dy], tx);
                        }
                        (Some(id), None) => {
                            self.move_layer(id, [dx, dy], [gesture.x, gesture.y], tx);
                        }
                        (None, _) => self.pan(dx, dy),
                    }
                } else if gesture.phase == Phase::Up
                    && let Some(id) = drag.click
                {
                    self.pick(Some(id), tx);
                }
                self.drag = (gesture.phase == Phase::Move).then_some(drag);
            }
        }
    }

    /// What a press at a canvas point takes hold of: the selected layer from anywhere inside it,
    /// so that one covered by its own content still moves, or else what is under the pointer,
    /// which it selects. With the selection held, also what to select if the press stays put.
    fn press(&mut self, pointer: [f32; 2], tx: &mut Tx) -> (Option<u32>, Option<u32>) {
        let point = self.view.to_page(pointer);
        let Some(page) = self.current_page() else {
            return (None, None);
        };
        let hit = hit_test(page, point);
        let held = self
            .selected
            .filter(|&selected| drags_selection(page, selected, hit, point));
        if held.is_some() {
            (held, hit.filter(|&hit| Some(hit) != held))
        } else {
            self.pick(hit, tx);
            (hit, None)
        }
    }

    /// What is on top at a canvas point.
    fn hit(&self, pointer: [f32; 2]) -> Option<u32> {
        hit_test(self.current_page()?, self.view.to_page(pointer))
    }

    /// Selects a layer from the canvas, and shows it in the tree.
    fn pick(&mut self, id: Option<u32>, tx: &mut Tx) {
        self.select(id);
        layers::follow(&mut self.tree, id, tx);
    }

    /// Moves a layer by a travel in window points, with the pointer at `pointer` on the canvas.
    /// One that auto layout places changes its turn among its siblings instead.
    fn move_layer(&mut self, id: u32, [dx, dy]: [f32; 2], pointer: [f32; 2], tx: &mut Tx) {
        if dx == 0.0 && dy == 0.0 {
            return;
        }
        // Inside an instance, the component says where a layer is.
        if self
            .current_page()
            .and_then(|page| page.layer(id))
            .is_some_and(|layer| layer.in_instance)
        {
            return;
        }
        if let Some(direction) = self
            .current_page()
            .and_then(|page| flow_of(page, id))
            .map(|stack| stack.direction)
        {
            let point = self.view.to_page(pointer);
            // A grid moves it to another cell, a stack to another turn.
            let turn = self.current_page().and_then(|page| {
                if direction == Direction::Grid {
                    drop_cell(page, id, point).map(Property::Cell)
                } else {
                    drop_index(page, id, point).map(Property::Order)
                }
            });
            if let Some(turn) = turn
                && self.record(id, &turn)
            {
                layers::follow(&mut self.tree, Some(id), tx);
                self.inspect();
                self.rebuild();
            }
            return;
        }
        let zoom = self.view.zoom;
        let moved = self
            .current_page()
            .and_then(|page| page.moved(id, f64::from(dx / zoom), f64::from(dy / zoom)));
        if let Some(position) = moved
            && self.record(id, &Property::Position(position))
        {
            self.inspect();
            self.rebuild();
        }
    }

    /// The selected layer's box, in the canvas's points, with corner handles where it can be
    /// resized.
    fn selection(&self) -> Option<Shape> {
        let (layer, to_page) = self.current_page()?.with_world(self.selected?)?;
        let to_canvas = self.view.transform([0.0, 0.0]).then_after(&to_page);
        #[expect(clippy::cast_possible_truncation, reason = "window points")]
        let points = corners(layer, &to_canvas).map(|(x, y)| [x as f32, y as f32]);
        let mut outline = rune::Path::new().move_to(points[0]);
        for point in &points[1..] {
            outline = outline.line_to(*point);
        }
        let mut shape =
            Shape::new().stroke_path_styled(&outline.close(), 1.5, &StrokeStyle::new(), SELECTION);
        for [x, y] in points.into_iter().filter(|_| layer.resizable()) {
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

    /// The part of the scene the canvas shows, in the scene's units.
    fn visible(&self, scene: &Scene) -> [f32; 4] {
        let at = |screen: [f32; 2]| {
            [0, 1].map(|i| (screen[i] - self.view.pan[i]) / self.view.zoom - scene.origin[i])
        };
        let [left, top] = at([0.0, 0.0]);
        let [right, bottom] = at(self.size);
        [left, top, right, bottom]
    }

    pub(super) fn canvas(&self) -> El {
        let [width, height] = self.size;
        let mut surface = el()
            .key("canvas")
            .grow(1.0)
            .min_w(0.0)
            .h_full()
            .fill(BACKGROUND)
            .clip_rounded(0.0)
            .on_layout(Self::laid_out)
            .on_wheel(|editor: &mut Self, event, _| editor.wheel(event))
            .on_magnify(|editor: &mut Self, event, _| editor.magnify(event))
            .pointer_buttons([PointerButton::Middle])
            .cursor(self.cursor)
            .on_pointer_move_local(|editor: &mut Self, event, tx| {
                editor.hover([event.x, event.y], tx);
            })
            .on_drag(|editor: &mut Self, gesture, tx| {
                let button = tx.button();
                editor.drag(gesture, button, tx);
            });
        if let Some(scene) = &self.scene {
            let zoom = self.view.zoom;
            self.camera_offset
                .snap([0, 1].map(|i| self.view.pan[i] + zoom * scene.origin[i]));
            self.camera_zoom.snap(zoom);
            surface = surface.child(
                el().absolute(0.0, 0.0)
                    .size(scene.size.0, scene.size.1)
                    .origin(0.0, 0.0)
                    .live_offset(&self.camera_offset)
                    .live_scale(&self.camera_zoom)
                    .children(scene.elements(self.visible(scene), zoom)),
            );
        }
        if let Some(shape) = self.selection() {
            surface = surface.child(canvas(shape).size(width, height).absolute(0.0, 0.0));
        }
        surface
    }
}
