//! Constraints: how a layer follows the sides of its frame as the frame is resized. A button
//! beside its position opens them as a diagram and a menu for each axis, and the canvas draws
//! what they hold it to.

use open_pencil_native_model::{
    document::{Affine, Layer},
    history::Property,
    layout::{Constraint, constrained},
};
use rune::{El, Path, Shape, StrokeStyle, col, el, icon, row};
use rune_kit_core::Placement;

use super::{
    Editor,
    canvas::SELECTION,
    chrome::{Popup, icon_button, menu::Command, words},
    icons,
    inspector::{GAP, HALF, pair},
};

/// The height of the diagram, that of the two menus beside it.
const HEIGHT: f32 = 56.0;
/// The box in the diagram's middle that stands for the layer: its corner and size.
const HELD: [f32; 4] = [26.0, 16.0, 36.0, 24.0];
/// A side of the diagram: what it is called, the constraint it gives, on which axis, where it is
/// pressed, and the mark drawn there, each as a corner and a size in the diagram.
type Side = (&'static str, usize, Constraint, [f32; 4], [f32; 4]);
const SIDES: [Side; 6] = [
    (
        "Constrain left",
        0,
        Constraint::Start,
        [0.0, 16.0, 26.0, 24.0],
        [8.0, 27.0, 14.0, 2.0],
    ),
    (
        "Constrain right",
        0,
        Constraint::End,
        [62.0, 16.0, 26.0, 24.0],
        [66.0, 27.0, 14.0, 2.0],
    ),
    (
        "Constrain top",
        1,
        Constraint::Start,
        [26.0, 0.0, 36.0, 16.0],
        [43.0, 3.0, 2.0, 10.0],
    ),
    (
        "Constrain bottom",
        1,
        Constraint::End,
        [26.0, 40.0, 36.0, 16.0],
        [43.0, 43.0, 2.0, 10.0],
    ),
    (
        "Constrain center horizontally",
        0,
        Constraint::Center,
        [28.0, 22.0, 12.0, 12.0],
        [30.0, 27.0, 28.0, 2.0],
    ),
    (
        "Constrain center vertically",
        1,
        Constraint::Center,
        [40.0, 17.0, 8.0, 10.0],
        [43.0, 19.0, 2.0, 18.0],
    ),
];
/// The length of a dash on the canvas, and of the gap after it, in points.
const DASH: [f32; 2] = [4.0, 3.0];

/// What a constraint is called on an axis, across at 0 and down at 1.
fn name(axis: usize, constraint: Constraint) -> &'static str {
    match (axis, constraint) {
        (0, Constraint::Start) => "Left",
        (0, Constraint::End) => "Right",
        (0, Constraint::Stretch) => "Left and right",
        (_, Constraint::Start) => "Top",
        (_, Constraint::End) => "Bottom",
        (_, Constraint::Stretch) => "Top and bottom",
        (_, Constraint::Center) => "Center",
        (_, Constraint::Scale) => "Scale",
    }
}

/// The constraint a press on a side of the diagram gives an axis that has `held`: the side's, or
/// with `Shift` both sides, or back to the other one.
fn pressed(held: Constraint, side: Constraint, both: bool) -> Constraint {
    let other = match side {
        Constraint::Start => Constraint::End,
        Constraint::End => Constraint::Start,
        _ => return side,
    };
    match (both, held) {
        (true, Constraint::Stretch) => other,
        (true, held) if held == other => Constraint::Stretch,
        _ => side,
    }
}

impl Editor {
    /// The layers that take the constraints set for the selection: one layer, or what one group
    /// holds.
    fn constraint_targets(&self) -> Vec<u32> {
        self.current_page()
            .zip(self.selected())
            .map_or_else(Vec::new, |(page, id)| constrained(page, id))
    }

    /// What the selection's constraints are, as those of the first layer that takes them.
    pub(super) fn constraints(&self) -> Option<[Constraint; 2]> {
        let &first = self.constraint_targets().first()?;
        Some(self.current_page()?.layer(first)?.place.constraints)
    }

    /// The button that opens the selection's constraints, where it takes any.
    pub(super) fn constraints_toggle(&self) -> Option<El> {
        self.constraints()?;
        let open = self.chrome.constraints_open;
        Some(
            icon_button(self, &icons::CONSTRAINTS, "Constraints", open)
                .on_press(move |editor: &mut Self| editor.chrome.constraints_open = !open),
        )
    }

    /// The diagram and the menus of the selection's constraints, where they are open.
    pub(super) fn constraints_panel(&self, overlays: &mut Vec<El>) -> Option<El> {
        let held = self
            .constraints()
            .filter(|_| self.chrome.constraints_open)?;
        let t = self.tokens();
        let mut diagram = el()
            .key("constraints-diagram")
            .w(HALF)
            .h(HEIGHT)
            .radius(5.0)
            .fill(t.field)
            .child(
                el().absolute(HELD[0], HELD[1])
                    .size(HELD[2], HELD[3])
                    .radius(2.0)
                    .border(1.0, t.faint),
            );
        for (label, axis, side, [x, y, w, h], [mx, my, mw, mh]) in SIDES {
            let now = held[axis];
            let on = now == side || now == Constraint::Stretch && side != Constraint::Center;
            diagram = diagram
                .child(el().absolute(mx, my).size(mw, mh).fill(if on {
                    SELECTION
                } else {
                    t.faint
                }))
                .child(
                    el().key(label)
                        .label(label)
                        .absolute(x, y)
                        .size(w, h)
                        .on_press(move |editor: &mut Self, tx: &mut rune::Tx| {
                            editor.set_constraint(axis, pressed(now, side, tx.mods().shift));
                        }),
                );
        }
        let menus = col().w(HALF).gap(GAP).children([0, 1].map(|axis| {
            let trigger = row()
                .key(format!("constraint-{axis}"))
                .w(HALF)
                .h(24.0)
                .px(8.0)
                .radius(5.0)
                .center_y()
                .fill(t.field)
                .label(["Horizontal constraint", "Vertical constraint"][axis])
                .child(words(name(axis, held[axis]), t.text).truncate())
                .child(el().grow(1.0))
                .child(icon(&icons::CHEVRON, 14.0).color(t.muted));
            let items = [
                Constraint::Start,
                Constraint::End,
                Constraint::Stretch,
                Constraint::Center,
                Constraint::Scale,
            ]
            .map(|constraint| {
                let command = Command::Constrain(axis, constraint);
                ((name(axis, constraint), "", command), None)
            });
            self.dropdown(
                Popup::Constraint(axis),
                trigger,
                &items,
                Placement::BottomEnd,
                overlays,
            )
        }));
        Some(pair(diagram, menus, None))
    }

    /// Gives the selection's layers a constraint on one axis, as one step.
    pub(super) fn set_constraint(&mut self, axis: usize, constraint: Constraint) {
        self.chrome.popup = None;
        let targets = self.constraint_targets();
        self.history.seal();
        let mark = self.history.mark();
        for id in targets {
            let held = self
                .current_page()
                .and_then(|page| page.layer(id))
                .map(|layer| layer.place.constraints);
            let Some(mut held) = held else {
                continue;
            };
            held[axis] = constraint;
            self.record(id, &Property::Constraints(held));
        }
        if self.history.mark() > mark {
            self.history.join(mark, false);
        }
        self.history.seal();
    }

    /// Adds to `shape` the dashed lines from the selected layer to the sides of its frame that
    /// its constraints hold it to, while they are open.
    pub(super) fn constraint_marks(&self, shape: Shape) -> Shape {
        let Some(path) = self.constraint_lines() else {
            return shape;
        };
        shape.stroke_path_styled(&path, 1.0, &StrokeStyle::new(), SELECTION)
    }

    fn constraint_lines(&self) -> Option<Path> {
        if !self.chrome.constraints_open {
            return None;
        }
        let page = self.current_page()?;
        let id = self.selected()?;
        // Those of one layer: a group's layers each have their own.
        if constrained(page, id) != [id] {
            return None;
        }
        let (layer, world) = page.with_world(id)?;
        let mut frame: &Layer = page.parent_of(id)?;
        while frame.fits_children {
            frame = page.parent_of(frame.id)?;
        }
        let (_, frame_world) = page.with_world(frame.id)?;
        let into = frame_world.inverse()?;
        let [low, high] = bounds(layer, &into.then_after(&world));
        let middle = [0, 1].map(|axis| f64::midpoint(low[axis], high[axis]));
        let shown = self.view.transform([0.0, 0.0]).then_after(&frame_world);
        #[expect(clippy::cast_possible_truncation, reason = "window points")]
        let at = |point: [f64; 2]| {
            let (x, y) = shown.apply(point[0], point[1]);
            [x as f32, y as f32]
        };
        let mut path = Path::new();
        for axis in 0..2 {
            let across = 1 - axis;
            let point = |along: f64| {
                let mut point = middle;
                point[axis] = along;
                point[across] = middle[across];
                at(point)
            };
            let held = layer.place.constraints[axis];
            let size = frame.size[axis];
            if matches!(held, Constraint::Start | Constraint::Stretch) {
                path = dashed(path, point(0.0), point(low[axis]));
            }
            if matches!(held, Constraint::End | Constraint::Stretch) {
                path = dashed(path, point(high[axis]), point(size));
            }
            if held == Constraint::Center {
                path = dashed(path, point(size / 2.0), point(middle[axis]));
            }
        }
        Some(path)
    }
}

/// The box around a layer placed by `to`, as its least and most corners.
fn bounds(layer: &Layer, to: &Affine) -> [[f64; 2]; 2] {
    let [width, height] = layer.size;
    let corners = [[0.0, 0.0], [width, 0.0], [width, height], [0.0, height]].map(|[x, y]| {
        let (x, y) = to.apply(x, y);
        [x, y]
    });
    corners
        .iter()
        .fold([[f64::MAX; 2], [f64::MIN; 2]], |[low, high], corner| {
            [
                [0, 1].map(|axis| low[axis].min(corner[axis])),
                [0, 1].map(|axis| high[axis].max(corner[axis])),
            ]
        })
}

/// `path` with a dashed line from one window point to another.
fn dashed(mut path: Path, from: [f32; 2], to: [f32; 2]) -> Path {
    let length = (to[0] - from[0]).hypot(to[1] - from[1]);
    if length < 1.0 {
        return path;
    }
    let step = [0, 1].map(|axis| (to[axis] - from[axis]) / length);
    let point = |along: f32| [0, 1].map(|axis| from[axis] + step[axis] * along);
    let mut along = 0.0;
    while along < length {
        path = path
            .move_to(point(along))
            .line_to(point((along + DASH[0]).min(length)));
        along += DASH[0] + DASH[1];
    }
    path
}
