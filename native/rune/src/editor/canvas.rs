//! The canvas: the page under its camera, the selection over it, and what the pointer does with
//! them.

use open_pencil_native_model::{
    document::{Affine, Layer, Page},
    history::Property,
    layout::{Direction, drop_cell, drop_index, flow_of},
    snap::{self, Anchor, Guide},
    view::{View, corners, page_bounds},
};
use rune::{
    Color, Drag, El, MagnifyEvent, Phase, PointerButton, Shape, StrokeStyle, Tx, WheelEvent,
    canvas, canvas_live, el,
};

mod grids;
mod labels;
mod press;

use super::{
    Editor, components::CarriedComponent, create::Drawing, layers, resize::Grip, turning::Spin,
};
use crate::scene::{Scene, TextMeasure, scene_color};

/// The selection's blue, `#0d99ff`, in linear light.
pub(super) const SELECTION: Color = Color {
    r: 0.004,
    g: 0.318_5,
    b: 1.0,
    a: 1.0,
};
/// The lines that show what a dragged layer snapped to, `#ff3b30`, in linear light.
const GUIDE: Color = Color {
    r: 1.0,
    g: 0.044,
    b: 0.029,
    a: 1.0,
};
/// What of a moved box can line up: both sides and the middle, along each axis.
const SIDES: &[Anchor] = &[Anchor::Low, Anchor::Middle, Anchor::High];
const HANDLE_SIZE: f32 = 7.0;
/// A press that travels less than this, in window points, selects without moving anything.
const DRAG_THRESHOLD: f32 = 4.0;
/// Wheel travel, in points, that doubles or halves the zoom with Ctrl held.
const WHEEL_PER_DOUBLING: f32 = 200.0;
/// The finest rasterized paints get, in pixels per page unit.
const MAX_RESOLUTION: f64 = 4.0;

/// What a primary or middle drag is doing.
#[derive(Debug)]
pub(super) struct Dragging {
    held: Held,
    /// What a press that does not travel does, where it waited to see.
    click: Option<Click>,
    /// How much of the gesture's travel has been applied.
    applied: [f32; 2],
    moved: bool,
    /// What the dragged layers line up with, shown while the drag lasts.
    guides: Vec<Guide>,
}

/// What a drag has hold of.
#[derive(Debug)]
enum Held {
    /// The canvas, which it pans.
    View,
    /// The selection, which it moves.
    Layers,
    /// A resize handle of the layer.
    Handle(u32, Grip),
    /// A corner of the selected layer, which turns it.
    Turn(Spin),
    /// The box of a layer being drawn.
    Draw(Drawing),
    /// A box from one page point to another, which selects what it crosses of the frame
    /// `within`, or of the page, besides what was `kept`.
    Box {
        from: [f64; 2],
        to: [f64; 2],
        within: Option<u32>,
        kept: Vec<u32>,
    },
    Nothing,
}

/// What a click does to the selection.
#[derive(Debug, Clone, Copy)]
enum Click {
    Select(Option<u32>),
    Toggle(u32),
}

/// The layer `id` of the page, and the corners of its box on the canvas.
pub(super) fn boxed<'a>(
    page: &'a Page,
    on_canvas: &Affine,
    id: u32,
) -> Option<(&'a Layer, [[f32; 2]; 4])> {
    let (layer, to_page) = page.with_world(id)?;
    let to_canvas = on_canvas.then_after(&to_page);
    #[expect(clippy::cast_possible_truncation, reason = "window points")]
    let points = corners(layer, &to_canvas).map(|(x, y)| [x as f32, y as f32]);
    Some((layer, points))
}

/// `shape` with a box's sides drawn on it, `width` points thick.
pub(super) fn outline(shape: Shape, points: [[f32; 2]; 4], width: f32) -> Shape {
    let mut path = rune::Path::new().move_to(points[0]);
    for point in &points[1..] {
        path = path.line_to(*point);
    }
    shape.stroke_path_styled(&path.close(), width, &StrokeStyle::new(), SELECTION)
}

/// The layers among `ids` that can be put anywhere: not where a component or auto layout places
/// them.
pub(super) fn free_to_move(page: &Page, ids: &[u32]) -> Vec<u32> {
    let free = |id: &u32| {
        page.layer(*id).is_some_and(|layer| !layer.in_instance) && flow_of(page, *id).is_none()
    };
    ids.iter().copied().filter(free).collect()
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
        let scene = Scene::build(
            page,
            self.resolution,
            &mut self.rasters,
            &self.web_fonts,
            self.writing,
        );
        self.web_fonts
            .want(scene.notes.missing_fonts.keys().cloned());
        self.scene = Some(scene);
    }

    /// Rasterizes paints again when the zoom crosses a power of two.
    pub(super) fn follow_zoom(&mut self) {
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
        // The canvas moved under the pointer.
        self.hovered = self.under([event.x, event.y], event.mods);
        true
    }

    fn magnify(&mut self, event: MagnifyEvent) -> bool {
        self.zoom_at([event.x, event.y], 1.0 + event.delta);
        true
    }

    fn drag(&mut self, gesture: &Drag, button: PointerButton, tx: &mut Tx) {
        let pointer = [gesture.x, gesture.y];
        match gesture.phase {
            Phase::Down => {
                // What the press selects is not yet what a later click would.
                self.hovered = None;
                let panning = button == PointerButton::Middle || self.space || self.hand;
                let hit = self.hit(pointer);
                // The field keeps the keys for a press on its text.
                if self.writing.is_none_or(|id| hit != Some(id)) {
                    // Keys go to the canvas again, not to the field or tree used last.
                    tx.blur();
                }
                if !panning && self.press_twice(hit, gesture.clicks, tx) {
                    return;
                }
                let grip = self.grip(pointer).zip(self.selected());
                // A press on a handle that stays put selects what is under it.
                let under = self
                    .hit(pointer)
                    .filter(|&hit| Some(hit) != self.selected())
                    .map(|hit| Click::Select(Some(hit)));
                let (held, click) = if panning {
                    (Held::View, None)
                } else if let Some(drawing) = self.start_drawing(pointer) {
                    (Held::Draw(drawing), None)
                } else if let Some((grip, id)) = grip {
                    (Held::Handle(id, grip), under)
                } else if let Some(spin) = self.spin_at(pointer) {
                    (Held::Turn(spin), under)
                } else {
                    self.press(pointer, tx)
                };
                self.drag = Some(Dragging {
                    held,
                    click,
                    applied: [0.0; 2],
                    moved: false,
                    guides: Vec::new(),
                });
            }
            Phase::Move | Phase::Up => {
                let Some(mut drag) = self.drag.take() else {
                    return;
                };
                drag.moved |= gesture.dx.hypot(gesture.dy) >= DRAG_THRESHOLD;
                if drag.moved {
                    let total = [gesture.dx, gesture.dy];
                    let step = [total[0] - drag.applied[0], total[1] - drag.applied[1]];
                    drag.applied = total;
                    match &mut drag.held {
                        Held::View => self.pan(step[0], step[1]),
                        Held::Layers => {
                            drag.guides = self.move_selection(step, total, pointer, tx);
                        }
                        // A handle goes by its whole travel, from the layer as it was.
                        Held::Handle(id, grip) => {
                            drag.guides = self.resize_layer(*id, *grip, total, tx);
                        }
                        Held::Turn(spin) => self.spin(*spin, pointer, tx.mods().shift),
                        Held::Box {
                            from,
                            to,
                            within,
                            kept,
                        } => {
                            let reached = self.view.to_page(pointer);
                            *to = reached;
                            self.take_within(*from, reached, *within, kept, tx);
                        }
                        Held::Draw(drawing) => {
                            let mods = tx.mods();
                            drawing.reach(self.view.to_page(pointer), mods.shift, mods.alt);
                        }
                        Held::Nothing => {}
                    }
                } else if gesture.phase == Phase::Up {
                    match drag.click {
                        Some(Click::Select(id)) => self.pick(id, tx),
                        Some(Click::Toggle(id)) => self.toggle(id, tx),
                        None => {}
                    }
                }
                if gesture.phase == Phase::Up
                    && let Held::Draw(drawing) = &drag.held
                {
                    self.make(drawing, drag.moved, tx);
                    return;
                }
                self.drag = (gesture.phase == Phase::Move).then_some(drag);
            }
        }
    }

    /// The lines the drag in progress shows.
    #[cfg(test)]
    pub(super) fn guides(&self) -> &[Guide] {
        self.drag.as_ref().map_or(&[], |drag| &drag.guides)
    }

    /// Moves the selected layers with a drag: by `step` since it last did, or `total` since it
    /// began, with the pointer at `pointer` on the canvas. Returns what they lined up with,
    /// which `Ctrl` keeps them from doing.
    fn move_selection(
        &mut self,
        step: [f32; 2],
        total: [f32; 2],
        pointer: [f32; 2],
        tx: &mut Tx,
    ) -> Vec<Guide> {
        // One that auto layout or a component places goes by turns, not by travel.
        if let Some(id) = self.selected()
            && self.current_page().is_some_and(|page| {
                flow_of(page, id).is_some() || page.layer(id).is_some_and(|layer| layer.in_instance)
            })
        {
            self.reorder_layer(id, step, pointer, tx);
            return Vec::new();
        }
        let zoom = f64::from(self.view.zoom);
        let mut by = total.map(|travel| f64::from(travel) / zoom);
        let shown = self.page;
        let Some(document) = &mut self.document else {
            return Vec::new();
        };
        let Some(page) = document.pages.get(shown) else {
            return Vec::new();
        };
        let free = free_to_move(page, &self.selection);
        if free.is_empty() {
            self.notice = Some("Layers that auto layout places are moved one at a time".into());
            return Vec::new();
        }
        // From where the drag began, so that a group that refits moves none of them twice.
        self.history.retake(&mut document.pages);
        let mark = self.history.mark();
        let page = &document.pages[shown];
        let held = snap::around(free.iter().filter_map(|&id| snap::area_of(page, id)));
        let targets = (!tx.mods().cmd).then(|| snap::targets(page, &free));
        if let (Some([low, high]), Some(targets)) = (held, &targets) {
            let moved = [low, high].map(|[x, y]| [x + by[0], y + by[1]]);
            let found = snap::correction(moved, [SIDES, SIDES], targets, snap::REACH / zoom);
            // Along an axis where nothing is near, to a whole pixel.
            by = [0, 1].map(|axis| {
                let whole = moved[0][axis].round() - moved[0][axis];
                by[axis] + found[axis].unwrap_or(whole)
            });
        }
        let [dx, dy] = by;
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        for &id in &free {
            if let Some(position) = document.pages[shown].moved(id, dx, dy) {
                let position = Property::Position(position);
                self.history
                    .set(&mut document.pages, shown, id, &position, &mut measure);
            }
        }
        self.history.join(mark, true);
        if self.history.mark() > mark {
            self.unsaved = true;
            self.follow = true;
        }
        if self.history.followed() {
            self.rasters.clear();
        }
        let page = &document.pages[shown];
        let guides = targets.map_or_else(Vec::new, |targets| {
            snap::around(free.iter().filter_map(|&id| snap::area_of(page, id)))
                .map_or_else(Vec::new, |area| {
                    snap::guides(area, [SIDES, SIDES], &targets)
                })
        });
        self.inspect();
        self.rebuild();
        guides
    }

    /// Changes the turn among its siblings of a layer that auto layout places, as a drag with
    /// the pointer at `pointer` on the canvas has travelled since it last did.
    fn reorder_layer(&mut self, id: u32, [dx, dy]: [f32; 2], pointer: [f32; 2], tx: &mut Tx) {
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
                layers::follow(&mut self.tree, &[id], tx);
                self.inspect();
                self.rebuild();
            }
        }
    }

    /// The selected layers' boxes, in the canvas's points, with corner handles on one alone
    /// that can be resized, and the box being drawn to select.
    fn marks(&self) -> Option<Shape> {
        let page = self.current_page()?;
        let on_canvas = self.view.transform([0.0, 0.0]);
        let mut shape = Shape::new();
        let alone = self.selected();
        let mut marked = false;
        for &id in &self.selection {
            let Some((layer, points)) = boxed(page, &on_canvas, id) else {
                continue;
            };
            marked = true;
            shape = outline(shape, points, 1.5);
            for [x, y] in points
                .into_iter()
                .filter(|_| alone.is_some() && self.writing.is_none() && layer.resizable())
            {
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
        }
        if self.chrome.constraints_open {
            shape = self.constraint_marks(shape);
        }
        let drawn = match &self.drag {
            Some(Dragging {
                held: Held::Box { from, to, .. },
                moved: true,
                ..
            }) => Some([*from, *to]),
            Some(Dragging {
                held: Held::Draw(drawing),
                moved: true,
                ..
            }) => Some(drawing.corners),
            _ => None,
        };
        let line = matches!(
            &self.drag,
            Some(Dragging { held: Held::Draw(drawing), .. }) if drawing.is_line()
        );
        #[expect(clippy::cast_possible_truncation, reason = "window points")]
        for guide in self.drag.iter().flat_map(|drag| &drag.guides) {
            let end = |across: f64| {
                let point = if guide.axis == 0 {
                    on_canvas.apply(guide.at, across)
                } else {
                    on_canvas.apply(across, guide.at)
                };
                [point.0 as f32, point.1 as f32]
            };
            let ([x, y], [right, bottom]) = (end(guide.from), end(guide.to));
            // One point wide across the line.
            let line = if guide.axis == 0 {
                [x - 0.5, y, 1.0, bottom - y]
            } else {
                [x, y - 0.5, right - x, 1.0]
            };
            shape = shape.rect(line, GUIDE);
            marked = true;
        }
        if let Some([from, to]) = drawn {
            marked = true;
            #[expect(clippy::cast_possible_truncation, reason = "window points")]
            let at = |x: f64, y: f64| {
                let (x, y) = on_canvas.apply(x, y);
                [x as f32, y as f32]
            };
            let points = if line {
                let [start, end] = [at(from[0], from[1]), at(to[0], to[1])];
                [start, end, end, start]
            } else {
                [
                    at(from[0], from[1]),
                    at(to[0], from[1]),
                    at(to[0], to[1]),
                    at(from[0], to[1]),
                ]
            };
            shape = outline(shape, points, 1.5);
        }
        marked.then_some(shape)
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
            .fill(scene_color(self.page_color()))
            .clip_rounded(0.0)
            .on_layout(Self::laid_out)
            .on_wheel(|editor: &mut Self, event, _| editor.wheel(event))
            .on_magnify(|editor: &mut Self, event, _| editor.magnify(event))
            .pointer_buttons([PointerButton::Middle])
            .cursor(self.cursor)
            .on_pointer_move_local(|editor: &mut Self, event, tx| {
                editor.hover([event.x, event.y], tx);
            })
            .on_hover_change(|editor: &mut Self, inside, tx| {
                if !inside {
                    editor.hovered = None;
                    editor.outline_hovered();
                }
                tx.live_only();
            })
            .on_drag(|editor: &mut Self, gesture, tx| {
                let button = tx.button();
                editor.drag(gesture, button, tx);
            })
            // A component dragged from the Assets panel.
            .on_payload_drop(|editor: &mut Self, payload, point, tx| {
                if let Some(&CarriedComponent(guid)) = payload.downcast_ref() {
                    editor.place_component(guid, [point.x, point.y], false, tx);
                }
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
                    .children(scene.elements(self.visible(scene), zoom))
                    .children(scene.field.as_ref().map(|field| self.field(field))),
            );
        }
        if let Some(shape) = self.guide_marks() {
            surface = surface.child(canvas(shape).size(width, height).absolute(0.0, 0.0));
        }
        // Painted live, so that pointing at another layer builds nothing again.
        self.outline_hovered();
        surface = surface.child(
            canvas_live(&self.hover_outline)
                .size(width, height)
                .absolute(0.0, 0.0),
        );
        if let Some(shape) = self.marks() {
            surface = surface.child(canvas(shape).size(width, height).absolute(0.0, 0.0));
        }
        surface
            .children(self.frame_names())
            .children(self.size_badge())
    }
}
