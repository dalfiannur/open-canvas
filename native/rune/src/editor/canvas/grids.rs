//! Layout guides over the canvas: as in Figma they draw over everything on the page, clipped
//! only by their frame and the frames that clip it, and never into exports.

use open_pencil_native_model::{
    document::{Affine, Layer},
    grids::{GridPattern, LayoutGrid, can_grid},
    view::corners,
};
use rune::Shape;

use crate::{editor::Editor, scene::scene_color};

/// Squares closer than this on screen are not drawn, being only a tint by then.
const CLOSEST: f32 = 4.0;

/// A box of the canvas: left, top, right, bottom.
type Area = [f64; 4];

fn empty([left, top, right, bottom]: Area) -> bool {
    left >= right || top >= bottom
}

/// The part of `area` that `points` also covers, boxed.
fn within(area: Area, points: [(f64, f64); 4]) -> Area {
    let [mut left, mut top] = [f64::INFINITY; 2];
    let [mut right, mut bottom] = [f64::NEG_INFINITY; 2];
    for (x, y) in points {
        (left, top) = (left.min(x), top.min(y));
        (right, bottom) = (right.max(x), bottom.max(y));
    }
    [
        left.max(area[0]),
        top.max(area[1]),
        right.min(area[2]),
        bottom.min(area[3]),
    ]
}

/// The convex polygon cut to `area`, one side at a time.
fn clipped(mut polygon: Vec<(f64, f64)>, [left, top, right, bottom]: Area) -> Vec<(f64, f64)> {
    // A side as the coordinate it bounds, where, and whether what is inside is above it.
    for (axis, at, above) in [
        (0, left, true),
        (0, right, false),
        (1, top, true),
        (1, bottom, false),
    ] {
        let along = |point: (f64, f64)| if axis == 0 { point.0 } else { point.1 };
        let inside = |point| {
            if above {
                along(point) >= at
            } else {
                along(point) <= at
            }
        };
        let mut kept = Vec::with_capacity(polygon.len() + 1);
        for (index, &to) in polygon.iter().enumerate() {
            let from = polygon[(index + polygon.len() - 1) % polygon.len()];
            if inside(from) != inside(to) {
                let t = (at - along(from)) / (along(to) - along(from));
                kept.push((from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t));
            }
            if inside(to) {
                kept.push(to);
            }
        }
        polygon = kept;
    }
    polygon
}

/// Calls `found` with each shown frame that has guides, its place on the canvas, and what of
/// the canvas it draws them in.
fn framed(
    layers: &[Layer],
    parent: Affine,
    clip: Area,
    found: &mut impl FnMut(&Layer, Affine, Area),
) {
    for layer in layers.iter().filter(|layer| layer.visible) {
        let world = parent.then_after(&layer.transform);
        let inside = within(clip, corners(layer, &world));
        if !layer.grids.is_empty() && can_grid(layer) && !empty(inside) {
            found(layer, world, inside);
        }
        let clip = if layer.clips { inside } else { clip };
        // A boolean operation draws its result, not its operands.
        if layer.boolean.is_none() && !empty(clip) {
            framed(&layer.children, world, clip, found);
        }
    }
}

impl Editor {
    /// The rectangles of a guide, in the space of the frame of `size` that has it.
    fn guide_areas(&self, grid: &LayoutGrid, [width, height]: [f64; 2]) -> Vec<Area> {
        let zoom = f64::from(self.view.zoom);
        match grid.pattern {
            GridPattern::Columns => grid
                .sections(width)
                .into_iter()
                .map(|[start, end]| [start, 0.0, end, height])
                .collect(),
            GridPattern::Rows => grid
                .sections(height)
                .into_iter()
                .map(|[start, end]| [0.0, start, width, end])
                .collect(),
            GridPattern::Grid if grid.size * self.view.zoom < CLOSEST => Vec::new(),
            GridPattern::Grid => {
                // A line is one point wide however far the view is zoomed.
                let line = 1.0 / zoom;
                let across = grid.lines(width).map(|x| [x, 0.0, x + line, height]);
                let down = grid.lines(height).map(|y| [0.0, y, width, y + line]);
                across.chain(down).collect()
            }
        }
    }

    /// The layout guides of the page's frames, unless they are hidden.
    pub(super) fn guide_marks(&self) -> Option<Shape> {
        if self.chrome.grids_hidden {
            return None;
        }
        let page = self.current_page()?;
        let [width, height] = self.size.map(f64::from);
        let mut shape = Shape::new();
        let mut marked = false;
        let on_canvas = self.view.transform([0.0, 0.0]);
        let canvas = [0.0, 0.0, width, height];
        framed(
            &page.layers,
            on_canvas,
            canvas,
            &mut |layer, world, clip| {
                for (grid, _) in layer.grids.iter().filter(|&&(_, shown)| shown) {
                    let color = scene_color(grid.color);
                    for [left, top, right, bottom] in self.guide_areas(grid, layer.size) {
                        let points = [(left, top), (right, top), (right, bottom), (left, bottom)]
                            .map(|(x, y)| world.apply(x, y));
                        if empty(within(clip, points)) {
                            continue;
                        }
                        #[expect(clippy::cast_possible_truncation, reason = "window points")]
                        let points: Vec<[f32; 2]> = clipped(points.to_vec(), clip)
                            .into_iter()
                            .map(|(x, y)| [x as f32, y as f32])
                            .collect();
                        shape = std::mem::take(&mut shape).fill(points, color);
                        marked = true;
                    }
                }
            },
        );
        marked.then_some(shape)
    }
}
