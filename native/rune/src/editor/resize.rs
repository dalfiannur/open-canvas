//! The handles of the selected layer's box: its corners and sides, dragged to resize it, with
//! `Shift` to keep its proportions and `Alt` to keep its middle.

use open_pencil_native_model::{
    document::{Affine, Layer},
    history::Property,
    layout::flow_of,
    resize::{Handle, resized},
    snap::{self, Anchor, Guide},
};
use rune::{Cursor, Tx};

use super::Editor;

/// How near a corner, and a side, the pointer takes hold of it, in window points.
const CORNER_REACH: f64 = 7.0;
const EDGE_REACH: f64 = 4.0;
/// A box narrower than this on screen keeps its inside for moving it.
const ROOMY: f64 = 16.0;

/// A handle as it was taken hold of, with the layer as it was then.
#[derive(Debug, Clone, Copy)]
pub(super) struct Grip {
    handle: Handle,
    size: [f64; 2],
    transform: Affine,
    /// The layer's place on the page.
    world: Affine,
}

impl Grip {
    /// The box of the layer as it was taken hold of; none for one turned or mirrored, whose
    /// sides follow no line of the page.
    fn area(&self) -> Option<snap::Area> {
        let Affine { a, b, c, d, tx, ty } = self.world;
        let straight = b.abs() < 1e-6 && c.abs() < 1e-6 && a > 0.0 && d > 0.0;
        let [width, height] = self.size;
        straight.then_some([[tx, ty], [tx + a * width, ty + d * height]])
    }

    /// The sides the handle drags, along each axis.
    fn sides(&self) -> Option<[&'static [Anchor]; 2]> {
        self.area()?;
        Some(self.handle.map(|side| -> &[Anchor] {
            match side {
                0 => &[],
                1.. => &[Anchor::High],
                _ => &[Anchor::Low],
            }
        }))
    }
}

impl Editor {
    /// The selected layer, its place on the page, and its place on the canvas, where it can be
    /// resized.
    fn resizable(&self) -> Option<(&Layer, Affine, Affine)> {
        // A text being written is selected in, not resized.
        if self.writing.is_some() {
            return None;
        }
        let (layer, world) = self.current_page()?.with_world(self.selected()?)?;
        let on_canvas = self.view.transform([0.0, 0.0]).then_after(&world);
        layer.resizable().then_some((layer, world, on_canvas))
    }

    /// The handle under a canvas point.
    fn handle_at(&self, [x, y]: [f32; 2]) -> Option<Handle> {
        let (layer, _, on_canvas) = self.resizable()?;
        let (u, v) = on_canvas.inverse()?.apply(f64::from(x), f64::from(y));
        // The point and the box along the layer's own sides, in window points.
        let scale = [
            on_canvas.a.hypot(on_canvas.b),
            on_canvas.c.hypot(on_canvas.d),
        ];
        handle_of(
            [u * scale[0], v * scale[1]],
            [layer.size[0] * scale[0], layer.size[1] * scale[1]],
        )
    }

    /// Takes hold of the handle under a canvas point.
    pub(super) fn grip(&self, pointer: [f32; 2]) -> Option<Grip> {
        let handle = self.handle_at(pointer)?;
        let (layer, world, _) = self.resizable()?;
        Some(Grip {
            handle,
            size: layer.size,
            transform: layer.transform,
            world,
        })
    }

    /// Resizes a layer as its handle stands `travel` window points from where it was taken.
    /// Returns what the dragged sides lined up with, which `Ctrl` keeps them from doing.
    pub(super) fn resize_layer(
        &mut self,
        id: u32,
        grip: Grip,
        travel: [f32; 2],
        tx: &mut Tx,
    ) -> Vec<Guide> {
        let Some(inverse) = grip.world.inverse() else {
            return Vec::new();
        };
        let zoom = f64::from(self.view.zoom);
        let mut by = travel.map(|travel| f64::from(travel) / zoom);
        let mods = tx.mods();
        let sides = grip.sides();
        // A kept shape would leave the line one side was drawn to, and auto layout moves what
        // its flow holds.
        let targets = self
            .current_page()
            .filter(|page| !mods.cmd && !mods.shift && flow_of(page, id).is_none())
            .zip(sides)
            .map(|(page, sides)| (snap::targets(page, &[id]), sides));
        if let (Some((targets, anchors)), Some([low, high])) = (&targets, grip.area()) {
            let mut moved = [low, high];
            for axis in 0..2 {
                let side = usize::from(grip.handle[axis] > 0);
                if grip.handle[axis] != 0 {
                    moved[side][axis] += by[axis];
                }
            }
            let found = snap::correction(moved, *anchors, targets, snap::REACH / zoom);
            by = [0, 1].map(|axis| by[axis] + found[axis].unwrap_or(0.0));
        }
        let from = inverse.apply(0.0, 0.0);
        let to = inverse.apply(by[0], by[1]);
        let (position, size) = resized(
            &grip.transform,
            grip.size,
            grip.handle,
            [to.0 - from.0, to.1 - from.1],
            mods.shift,
            mods.alt,
        );
        if self.record(id, &Property::Bounds { position, size }) {
            self.refresh(id);
            self.inspect();
        }
        targets.map_or_else(Vec::new, |(targets, anchors)| {
            self.current_page()
                .and_then(|page| snap::area_of(page, id))
                .map_or_else(Vec::new, |area| snap::guides(area, anchors, &targets))
        })
    }

    /// The resize cursor of the handle under a canvas point.
    pub(super) fn handle_cursor(&self, pointer: [f32; 2]) -> Option<Cursor> {
        let handle = self.handle_at(pointer)?;
        let (_, _, on_canvas) = self.resizable()?;
        Some(cursor_of(handle, &on_canvas))
    }
}

/// The handle of a box of `size` that a point by it takes hold of, both in window points along
/// the box's sides. A side of no length has no handles of its own.
fn handle_of([x, y]: [f64; 2], [width, height]: [f64; 2]) -> Option<Handle> {
    let inside = (0.0..=width).contains(&x) && (0.0..=height).contains(&y);
    if inside && (width > 0.0 && height > 0.0) && width.min(height) < ROOMY {
        return None;
    }
    let side = |at: f64, length: f64, reach: f64| -> i8 {
        let [low, high] = [at.abs(), (at - length).abs()];
        if length <= 0.0 || low.min(high) > reach {
            0
        } else if low < high {
            -1
        } else {
            1
        }
    };
    let beside = |at: f64, length: f64| (-EDGE_REACH..=length + EDGE_REACH).contains(&at);
    let corner = [side(x, width, CORNER_REACH), side(y, height, CORNER_REACH)];
    if corner[0] != 0 && corner[1] != 0 {
        return Some(corner);
    }
    let edge = [
        if beside(y, height) {
            side(x, width, EDGE_REACH)
        } else {
            0
        },
        if beside(x, width) {
            side(y, height, EDGE_REACH)
        } else {
            0
        },
    ];
    (edge != [0, 0]).then_some(edge)
}

/// The cursor that points the way a handle drags, on a layer turned as `on_canvas` turns it.
fn cursor_of([across, down]: Handle, on_canvas: &Affine) -> Cursor {
    let unit = |x: f64, y: f64| {
        let length = x.hypot(y).max(f64::MIN_POSITIVE);
        [x / length, y / length]
    };
    let right = unit(on_canvas.a, on_canvas.b);
    let lower = unit(on_canvas.c, on_canvas.d);
    let [x, y] =
        std::array::from_fn(|axis| f64::from(across) * right[axis] + f64::from(down) * lower[axis]);
    // Eighths of a turn from level, either way along the line.
    let eighth = (y.atan2(x).to_degrees().rem_euclid(180.0) + 22.5) % 180.0;
    match eighth {
        angle if angle < 45.0 => Cursor::ResizeEw,
        angle if angle < 90.0 => Cursor::ResizeNwse,
        angle if angle < 135.0 => Cursor::ResizeNs,
        _ => Cursor::ResizeNesw,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn corners_and_sides_are_taken_hold_of_and_the_inside_is_left() {
        let size = [100.0, 50.0];
        assert_eq!(handle_of([2.0, -3.0], size), Some([-1, -1]));
        assert_eq!(handle_of([104.0, 52.0], size), Some([1, 1]));
        assert_eq!(handle_of([102.0, 25.0], size), Some([1, 0]));
        assert_eq!(handle_of([50.0, 1.0], size), Some([0, -1]));
        assert_eq!(handle_of([50.0, 25.0], size), None);
        assert_eq!(handle_of([50.0, 60.0], size), None);
    }

    #[test]
    fn a_small_box_is_taken_hold_of_only_from_outside_and_a_line_by_its_ends() {
        assert_eq!(handle_of([1.0, 1.0], [10.0, 10.0]), None);
        assert_eq!(handle_of([-2.0, -2.0], [10.0, 10.0]), Some([-1, -1]));
        assert_eq!(handle_of([101.0, 1.0], [100.0, 0.0]), Some([1, 0]));
        assert_eq!(handle_of([50.0, 0.0], [100.0, 0.0]), None);
    }

    #[test]
    fn the_cursor_turns_with_the_layer() {
        let level = Affine::IDENTITY;
        assert_eq!(cursor_of([1, 0], &level), Cursor::ResizeEw);
        assert_eq!(cursor_of([0, -1], &level), Cursor::ResizeNs);
        assert_eq!(cursor_of([-1, -1], &level), Cursor::ResizeNwse);
        assert_eq!(cursor_of([1, -1], &level), Cursor::ResizeNesw);
        let quarter = Affine {
            a: 0.0,
            b: 1.0,
            c: -1.0,
            d: 0.0,
            ..level
        };
        assert_eq!(cursor_of([1, 0], &quarter), Cursor::ResizeNs);
    }
}
