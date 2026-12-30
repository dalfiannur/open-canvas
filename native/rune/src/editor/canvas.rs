//! The canvas: the page under its camera, the selection over it, and what the pointer does with
//! them.

use open_pencil_native_model::{
    history::Property,
    layout::{Direction, drop_cell, drop_index, flow_of},
    view::{View, corners, drags_selection, hit_test, marquee, outermost, page_bounds},
};
use rune::{
    Color, Drag, El, MagnifyEvent, Phase, PointerButton, Shape, StrokeStyle, Tx, WheelEvent,
    canvas, el,
};

use super::{Editor, create::Drawing, layers, resize::Grip};
use crate::scene::{Scene, TextMeasure};

const BACKGROUND: Color = Color {
    r: 0.0123,
    g: 0.0123,
    b: 0.0123,
    a: 1.0,
};
/// The selection's blue, `#0d99ff`, in linear light.
pub(super) const SELECTION: Color = Color {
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
#[derive(Debug)]
pub(super) struct Dragging {
    held: Held,
    /// What a press that does not travel does, where it waited to see.
    click: Option<Click>,
    /// How much of the gesture's travel has been applied.
    applied: [f32; 2],
    moved: bool,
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
        let pointer = [gesture.x, gesture.y];
        match gesture.phase {
            Phase::Down => {
                let panning = button == PointerButton::Middle || self.space;
                let hit = self.hit(pointer);
                // The field keeps the keys for a press on its text.
                if self.writing.is_none_or(|id| hit != Some(id)) {
                    // Keys go to the canvas again, not to the field or tree used last.
                    tx.blur();
                }
                if !panning && self.write_press(hit, gesture.clicks, tx) {
                    return;
                }
                let grip = self.grip(pointer).zip(self.selected());
                let (held, click) = if panning {
                    (Held::View, None)
                } else if let Some(drawing) = self.start_drawing(pointer) {
                    (Held::Draw(drawing), None)
                } else if let Some((grip, id)) = grip {
                    // A press on a handle that stays put selects what is under it.
                    let under = self.hit(pointer).filter(|&hit| hit != id);
                    (
                        Held::Handle(id, grip),
                        under.map(|hit| Click::Select(Some(hit))),
                    )
                } else {
                    self.press(pointer, tx)
                };
                self.drag = Some(Dragging {
                    held,
                    click,
                    applied: [0.0; 2],
                    moved: false,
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
                        Held::Layers => self.move_selection(step, total, pointer, tx),
                        // A handle goes by its whole travel, from the layer as it was.
                        Held::Handle(id, grip) => self.resize_layer(*id, *grip, total, tx),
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

    /// What a press at a canvas point takes hold of, and what it selects if it stays put.
    ///
    /// The selection is taken from anywhere inside one of its layers, so that one covered by its
    /// own content still moves. Off every layer, or on the bare part of a frame of the page that
    /// is not selected, a drag draws a box that selects. Elsewhere a press selects what is under
    /// the pointer and takes that; with `Shift` it adds it to the selection, or takes it out.
    fn press(&mut self, pointer: [f32; 2], tx: &mut Tx) -> (Held, Option<Click>) {
        let point = self.view.to_page(pointer);
        let shift = tx.mods().shift;
        let Some(page) = self.current_page() else {
            return (Held::Nothing, None);
        };
        let hit = hit_test(page, point);
        let inside = self
            .selection
            .iter()
            .any(|&selected| drags_selection(page, selected, hit, point));
        if inside && !shift {
            let click = hit.filter(|&hit| self.selection != [hit]);
            return (Held::Layers, click.map(|hit| Click::Select(Some(hit))));
        }
        let bare = hit.is_none_or(|hit| {
            !self.selection.contains(&hit)
                && page.layers.iter().any(|layer| {
                    layer.id == hit && !layer.fits_children && !layer.children.is_empty()
                })
        });
        if bare {
            let kept = if shift {
                self.selection.clone()
            } else {
                self.pick(None, tx);
                Vec::new()
            };
            let click = match (shift, hit) {
                (true, hit) => hit.map(Click::Toggle),
                (false, hit) => Some(Click::Select(hit)),
            };
            let held = Held::Box {
                from: point,
                to: point,
                within: hit,
                kept,
            };
            (held, click)
        } else if let Some(hit) = hit.filter(|_| shift) {
            self.toggle(hit, tx);
            let held = if self.selection.contains(&hit) {
                Held::Layers
            } else {
                Held::Nothing
            };
            (held, None)
        } else {
            self.pick(hit, tx);
            (Held::Layers, None)
        }
    }

    /// What is on top at a canvas point.
    fn hit(&self, pointer: [f32; 2]) -> Option<u32> {
        hit_test(self.current_page()?, self.view.to_page(pointer))
    }

    /// Selects a layer from the canvas, and shows it in the tree.
    fn pick(&mut self, id: Option<u32>, tx: &mut Tx) {
        self.select(id);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Takes the selected layer that is `id` or holds it out of the selection, or else adds `id`
    /// to it, in place of what it holds.
    fn toggle(&mut self, id: u32, tx: &mut Tx) {
        let Some(page) = self.current_page() else {
            return;
        };
        let holds = |holder: u32, id: u32| {
            page.layer(holder)
                .is_some_and(|layer| layer.find(id).is_some())
        };
        let mut selection = self.selection.clone();
        if let Some(at) = selection.iter().position(|&held| holds(held, id)) {
            selection.remove(at);
        } else {
            selection.retain(|&held| !holds(id, held));
            selection.push(id);
        }
        self.choose(selection);
        layers::follow(&mut self.tree, &self.selection, tx);
    }

    /// Selects what a box between two page points crosses, besides `kept`.
    fn take_within(
        &mut self,
        from: [f64; 2],
        to: [f64; 2],
        within: Option<u32>,
        kept: &[u32],
        tx: &mut Tx,
    ) {
        let Some(page) = self.current_page() else {
            return;
        };
        let area = [
            from[0].min(to[0]),
            from[1].min(to[1]),
            from[0].max(to[0]),
            from[1].max(to[1]),
        ];
        let mut ids = kept.to_vec();
        ids.extend(marquee(page, area, within));
        let ids = outermost(page, &ids);
        if ids != self.selection {
            self.choose(ids);
            layers::follow(&mut self.tree, &self.selection, tx);
        }
    }

    /// Moves the selected layers with a drag: by `step` since it last did, or `total` since it
    /// began, with the pointer at `pointer` on the canvas.
    fn move_selection(&mut self, step: [f32; 2], total: [f32; 2], pointer: [f32; 2], tx: &mut Tx) {
        if let Some(id) = self.selected() {
            self.move_layer(id, step, pointer, tx);
            return;
        }
        let zoom = self.view.zoom;
        let [dx, dy] = total.map(|travel| f64::from(travel / zoom));
        let shown = self.page;
        let Some(document) = &mut self.document else {
            return;
        };
        let Some(page) = document.pages.get(shown) else {
            return;
        };
        // What a component or auto layout places stays where it is.
        let free: Vec<u32> = self
            .selection
            .iter()
            .copied()
            .filter(|&id| {
                page.layer(id).is_some_and(|layer| !layer.in_instance)
                    && flow_of(page, id).is_none()
            })
            .collect();
        if free.is_empty() {
            self.notice = Some("Layers that auto layout places are moved one at a time".into());
            return;
        }
        // From where the drag began, so that a group that refits moves none of them twice.
        self.history.retake(&mut document.pages);
        let mark = self.history.mark();
        let mut measure = TextMeasure {
            fonts: &self.web_fonts,
        };
        for id in free {
            if let Some(position) = document.pages[shown].moved(id, dx, dy) {
                let position = Property::Position(position);
                self.history
                    .set(&mut document.pages, shown, id, &position, &mut measure);
            }
        }
        self.history.join(mark, true);
        self.unsaved = true;
        if self.history.followed() {
            self.rasters.clear();
        }
        self.inspect();
        self.rebuild();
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
                layers::follow(&mut self.tree, &[id], tx);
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

    /// The selected layers' boxes, in the canvas's points, with corner handles on one alone
    /// that can be resized, and the box being drawn to select.
    fn marks(&self) -> Option<Shape> {
        let page = self.current_page()?;
        let on_canvas = self.view.transform([0.0, 0.0]);
        let mut shape = Shape::new();
        let outline = |shape: Shape, points: [[f32; 2]; 4]| {
            let mut path = rune::Path::new().move_to(points[0]);
            for point in &points[1..] {
                path = path.line_to(*point);
            }
            shape.stroke_path_styled(&path.close(), 1.5, &StrokeStyle::new(), SELECTION)
        };
        let alone = self.selected();
        let mut marked = false;
        for &id in &self.selection {
            let Some((layer, to_page)) = page.with_world(id) else {
                continue;
            };
            marked = true;
            let to_canvas = on_canvas.then_after(&to_page);
            #[expect(clippy::cast_possible_truncation, reason = "window points")]
            let points = corners(layer, &to_canvas).map(|(x, y)| [x as f32, y as f32]);
            shape = outline(shape, points);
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
        if let Some([from, to]) = drawn {
            marked = true;
            #[expect(clippy::cast_possible_truncation, reason = "window points")]
            let at = |x: f64, y: f64| {
                let (x, y) = on_canvas.apply(x, y);
                [x as f32, y as f32]
            };
            let points = [
                at(from[0], from[1]),
                at(to[0], from[1]),
                at(to[0], to[1]),
                at(from[0], to[1]),
            ];
            shape = outline(shape, points);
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
                    .children(scene.elements(self.visible(scene), zoom))
                    .children(scene.field.as_ref().map(|field| self.field(field))),
            );
        }
        if let Some(shape) = self.marks() {
            surface = surface.child(canvas(shape).size(width, height).absolute(0.0, 0.0));
        }
        surface
    }
}
