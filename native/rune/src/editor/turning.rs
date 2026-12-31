//! Turning and mirroring the selected layers: by the `Position` section, the menu and keys, and a
//! drag outside a corner of the box.

use std::sync::OnceLock;

use open_pencil_native_model::{
    history::Property,
    turn::{Turn, angle, rotated_to, turned},
};
use rune::{Cursor, CursorImage};
use rune_kit_core::NumberFieldState;

use super::Editor;

/// How near a corner the resize handle holds, and how far past it a drag turns, in window
/// points.
const CORNER_REACH: f64 = 7.0;
const TURN_REACH: f64 = 22.0;
/// The degrees `Shift` turns by.
const STEP: f64 = 15.0;
const HELD: &str = "Layers inside instances keep their component\u{2019}s turn";

impl Editor {
    /// Turns or mirrors the selected layers about the middle of the box around them, as one step
    /// of the history.
    pub(super) fn turn(&mut self, turn: Turn) {
        let Some(page) = self.current_page() else {
            return;
        };
        if self.selection.is_empty() {
            return;
        }
        let moves = turned(page, &self.selection, turn);
        if moves.is_empty() {
            self.notice = Some(HELD.into());
            return;
        }
        self.stop_writing();
        self.history.seal();
        let mark = self.history.mark();
        for &(id, transform) in &moves {
            self.record(id, &Property::Transform(transform));
        }
        self.history.join(mark, false);
        self.history.seal();
        for (id, _) in moves {
            self.refresh(id);
        }
        self.inspect();
    }

    /// Turns the selected layer to `degrees` in its parent, about its own middle.
    pub(super) fn rotate_to(&mut self, degrees: f64) {
        let Some(layer) = self.selected_layer() else {
            return;
        };
        if layer.in_instance {
            self.notice = Some(HELD.into());
            return;
        }
        let transform = rotated_to(layer, degrees);
        self.edit(|_| Property::Transform(transform));
        // The corner the layer is placed by moves as it turns; the angle being typed stays.
        if let Some(layer) = self.selected_layer() {
            let [x, y] =
                [layer.transform.tx, layer.transform.ty].map(|at| NumberFieldState::new(Some(at)));
            (self.inspector.x, self.inspector.y) = (x, y);
        }
    }
}

/// A corner as it was taken hold of to turn the layer by, on the canvas.
#[derive(Debug, Clone, Copy)]
pub(super) struct Spin {
    /// The layer's middle, which it turns about.
    middle: [f64; 2],
    /// Where the pointer stood from the middle, and how far the layer was turned.
    from: f64,
    angle: f64,
    /// -1 in a mirrored parent, where the layer turns against the screen.
    way: f64,
}

/// The direction of `point` from `middle`, in degrees counterclockwise on screen.
fn direction([x, y]: [f64; 2], point: [f32; 2]) -> f64 {
    (y - f64::from(point[1]))
        .atan2(f64::from(point[0]) - x)
        .to_degrees()
}

/// Whether a point by a box of `size`, both in window points along the box's sides, is where a
/// drag turns it: diagonally outside a corner, past the corner's resize handle.
fn turns([x, y]: [f64; 2], [width, height]: [f64; 2]) -> bool {
    let past = |at: f64, length: f64| {
        let beyond = if at < 0.0 { -at } else { at - length };
        (beyond > 0.0).then_some(beyond)
    };
    past(x, width)
        .zip(past(y, height))
        .is_some_and(|(across, down)| {
            across.max(down) > CORNER_REACH && across.max(down) <= TURN_REACH
        })
}

impl Editor {
    /// Takes hold of the selected layer to turn it, where a canvas point is just outside one of
    /// its corners.
    pub(super) fn spin_at(&self, pointer: [f32; 2]) -> Option<Spin> {
        if self.writing.is_some() || self.tool.is_some() {
            return None;
        }
        let page = self.current_page()?;
        let (layer, world) = page.with_world(self.selected()?)?;
        if layer.in_instance {
            return None;
        }
        let on_canvas = self.view.transform([0.0, 0.0]).then_after(&world);
        let (u, v) = on_canvas
            .inverse()?
            .apply(f64::from(pointer[0]), f64::from(pointer[1]));
        let scale = [
            on_canvas.a.hypot(on_canvas.b),
            on_canvas.c.hypot(on_canvas.d),
        ];
        let size = [layer.size[0] * scale[0], layer.size[1] * scale[1]];
        if !turns([u * scale[0], v * scale[1]], size) {
            return None;
        }
        let (x, y) = on_canvas.apply(layer.size[0] / 2.0, layer.size[1] / 2.0);
        let mirrored = page
            .parent_of(layer.id)
            .and_then(|parent| page.with_world(parent.id))
            .is_some_and(|(_, parent)| parent.a * parent.d - parent.b * parent.c < 0.0);
        Some(Spin {
            middle: [x, y],
            from: direction([x, y], pointer),
            angle: angle(&layer.transform),
            way: if mirrored { -1.0 } else { 1.0 },
        })
    }

    /// Turns the layer as far as the pointer has gone round its middle, with `Shift` to whole
    /// steps of `STEP` degrees.
    pub(super) fn spin(&mut self, spin: Spin, pointer: [f32; 2], stepped: bool) {
        let round = direction(spin.middle, pointer) - spin.from;
        let mut degrees = spin.angle + spin.way * round;
        if stepped {
            degrees = (degrees / STEP).round() * STEP;
        }
        // As Figma counts them, within half a turn either way.
        self.rotate_to((degrees + 180.0).rem_euclid(360.0) - 180.0);
        self.inspect_geometry();
    }
}

/// The pointer that shows where a drag turns: two arrowheads on a quarter circle, black edged
/// with white.
pub(super) fn turn_cursor() -> Cursor {
    static IMAGE: OnceLock<Option<CursorImage>> = OnceLock::new();
    (*IMAGE.get_or_init(|| CursorImage::rgba(SIDE, SIDE, &turn_pixels(), [SIDE / 2; 2], 2.0)))
        .map_or(Cursor::Grab, Cursor::Image)
}

/// The cursor's side in pixels, twice its side in points.
const SIDE: u32 = 36;

/// How far a pixel's middle is from the segment between two points.
fn from_segment([x, y]: [f32; 2], [from, to]: [[f32; 2]; 2]) -> f32 {
    let [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    let along = ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy);
    let along = along.clamp(0.0, 1.0);
    (x - from[0] - along * dx).hypot(y - from[1] - along * dy)
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss,
    reason = "pixels of a small picture, their values held to 0..=255"
)]
fn turn_pixels() -> Vec<u8> {
    // A quarter circle about the lower left, from its top round to its right, and an arrowhead
    // at each end.
    let [centre, radius] = [[10.0_f32, 26.0], [16.0, 16.0]];
    let on_arc = |step: u8| {
        let turn = f32::from(step) / 8.0 * std::f32::consts::FRAC_PI_2;
        [
            centre[0] + radius[0] * turn.sin(),
            centre[1] - radius[1] * turn.cos(),
        ]
    };
    let mut strokes: Vec<[[f32; 2]; 2]> = (0..8).map(|at| [on_arc(at), on_arc(at + 1)]).collect();
    let [top, right] = [on_arc(0), on_arc(8)];
    for (tip, wings) in [
        (top, [[5.0, -4.0], [5.0, 4.0]]),
        (right, [[-4.0, -5.0], [4.0, -5.0]]),
    ] {
        strokes.extend(wings.map(|[x, y]| [tip, [tip[0] + x, tip[1] + y]]));
    }
    let mut pixels = Vec::with_capacity((SIDE * SIDE * 4) as usize);
    for row in 0..SIDE {
        for column in 0..SIDE {
            let at = [column as f32 + 0.5, row as f32 + 0.5];
            let away = strokes
                .iter()
                .fold(f32::MAX, |away, &stroke| away.min(from_segment(at, stroke)));
            // A black line two pixels wide inside a white one five wide.
            let cover = |reach: f32| (reach + 0.5 - away).clamp(0.0, 1.0);
            let ink = (255.0 * (1.0 - cover(1.2))) as u8;
            pixels.extend([ink, ink, ink, (255.0 * cover(2.6)) as u8]);
        }
    }
    pixels
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_box_is_turned_from_just_outside_a_corner_and_from_nowhere_else() {
        let size = [100.0, 50.0];
        for corner in [[-12.0, -12.0], [112.0, -10.0], [110.0, 62.0], [-10.0, 60.0]] {
            assert!(turns(corner, size), "{corner:?}");
        }
        // On the resize handle, beside a side, inside, and too far off.
        for elsewhere in [[-4.0, -4.0], [50.0, -12.0], [50.0, 25.0], [-40.0, -40.0]] {
            assert!(!turns(elsewhere, size), "{elsewhere:?}");
        }
    }
}
