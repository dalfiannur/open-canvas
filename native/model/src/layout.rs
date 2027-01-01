//! Figma's auto layout: how a frame stacks its children and sizes to them, recomputed for what
//! an edit changes. A layer that is not edited and keeps its width keeps the size the file has.

mod grid;
mod read;
mod solve;

use std::collections::HashSet;

use crate::{
    boolean,
    document::{Affine, Layer, Page},
    history::Property,
};

pub use grid::{drop_cell, step_cell};
pub(crate) use read::{fits_children, place_of, stack_of};

/// Sizes and places closer than this to what a layer has are no change: layout computes in
/// `f64` what Figma saved in `f32`.
const PRECISION: f64 = 0.01;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Direction {
    Horizontal,
    Vertical,
    /// Children stand in the cells their rows and columns make.
    Grid,
}

/// How large a grid's row or column is.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TrackSize {
    /// A share of the room the others leave.
    Flex(f64),
    Fixed(f64),
    /// As large as what stands in it.
    Hug,
}

/// A row or a column, which its grid's children name by its id.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Track {
    pub id: u64,
    pub size: TrackSize,
}

/// Where a grid frame's child stands: the ids of the row and column it starts in, and how many
/// columns and rows it spans.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cell {
    pub row: u64,
    pub column: u64,
    pub span: [usize; 2],
}

impl Direction {
    /// The axis children follow each other along: 0 is across, 1 is down.
    fn axis(self) -> usize {
        usize::from(self == Self::Vertical)
    }
}

/// Where children stand along a stack.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Justify {
    #[default]
    Start,
    Center,
    End,
    /// The room left is shared between the children, in place of the gap.
    Between,
    /// `Between`, but with one child in the middle.
    Evenly,
}

/// Where a child stands across a stack.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Across {
    #[default]
    Start,
    Center,
    End,
    /// As large as the frame's inner side.
    Fill,
}

/// An auto layout frame's settings.
#[derive(Debug, Clone, PartialEq)]
pub struct Stack {
    pub direction: Direction,
    pub wrap: bool,
    /// Between children along the stack, or between a grid's columns.
    pub gap: f64,
    /// Between wrapped lines, or between a grid's rows.
    pub line_gap: f64,
    /// A grid's columns and rows in order; a stack has none.
    pub columns: Vec<Track>,
    pub rows: Vec<Track>,
    /// Top, right, bottom, left.
    pub padding: [f64; 4],
    pub justify: Justify,
    pub align: Across,
    /// Wrapped lines are spread over the frame's side.
    pub spread_lines: bool,
    /// Whether the width, and the height, follow the children.
    pub hug: [bool; 2],
    /// Inside strokes take room of the padding, each side's where the sides differ: with the
    /// weight the layer had, so that an edit of the weight supersedes them.
    pub strokes: Option<StrokeRoom>,
    /// Strokes are included in layout: a line takes as much room as it is thick.
    pub counts_strokes: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct StrokeRoom {
    pub weight: f32,
    pub sides: Option<[f64; 4]>,
}

/// How a side follows its frame's side as that changes.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Constraint {
    #[default]
    Start,
    Center,
    End,
    Stretch,
    Scale,
}

/// How a layer sits in its parent.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Place {
    /// The cell of a grid frame the layer starts in, and where it stands in it, across then
    /// down.
    pub cell: Option<Cell>,
    pub cell_align: [Across; 2],
    /// Outside the stack's flow, where its constraints keep it.
    pub absolute: bool,
    /// Fills what is left along the stack.
    pub grow: bool,
    /// Across the stack, where the layer differs from the frame's alignment.
    pub align: Option<Across>,
    pub min: [Option<f64>; 2],
    pub max: [Option<f64>; 2],
    /// Across, then down.
    pub constraints: [Constraint; 2],
}

/// What of a layer follows its content or fills its stack, which giving a side a size ends.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Sizing {
    /// Whether a stack's width, and height, follow its children.
    pub hug: [bool; 2],
    pub grow: bool,
    pub align: Option<Across>,
    /// Whether a text's width, and height, follow its characters.
    pub text_auto: [bool; 2],
}

impl Sizing {
    #[must_use]
    pub fn of(layer: &Layer) -> Self {
        Self {
            hug: layer.stack.as_ref().map_or([false; 2], |stack| stack.hug),
            grow: layer.place.grow,
            align: layer.place.align,
            text_auto: layer
                .text
                .as_ref()
                .map_or([false; 2], |text| [text.auto_width, text.auto_height]),
        }
    }

    /// Exchanges these settings with the layer's.
    pub(crate) fn swap(&mut self, layer: &mut Layer) {
        let held = Self::of(layer);
        if let Some(stack) = &mut layer.stack {
            stack.hug = self.hug;
        }
        layer.place.grow = self.grow;
        layer.place.align = self.align;
        if let Some(text) = &mut layer.text {
            [text.auto_width, text.auto_height] = self.text_auto;
        }
        *self = held;
    }
}

/// The settings a layer is left with once its size, which was `old`, is set by hand; none where
/// that ends nothing.
pub(crate) fn released(page: &Page, id: u32, old: [f64; 2]) -> Option<Sizing> {
    let layer = page.layer(id)?;
    let held = Sizing::of(layer);
    let mut left = held;
    // A grid's child fills its cell's width and height as a row's does along and across.
    let along = page
        .parent_of(id)
        .and_then(|parent| parent.stack.as_deref())
        .filter(|_| !layer.place.absolute)
        .map(|stack| (stack.direction.axis(), stack.align));
    for (axis, (before, now)) in old.into_iter().zip(layer.size).enumerate() {
        if close(before, now) {
            continue;
        }
        left.hug[axis] = false;
        match along {
            Some((main, _)) if axis == main => left.grow = false,
            Some((_, align)) if layer.place.align.unwrap_or(align) == Across::Fill => {
                left.align = Some(Across::Start);
            }
            _ => {}
        }
        // A width by hand leaves the height to the lines; a height by hand fixes both.
        left.text_auto[0] = false;
        if axis == 1 {
            left.text_auto[1] = false;
        }
    }
    (left != held).then_some(left)
}

/// The stack whose flow holds the layer, which says where it is.
#[must_use]
pub fn flow_of(page: &Page, id: u32) -> Option<&Stack> {
    let stack = page.parent_of(id)?.stack.as_deref()?;
    let place = page.layer(id)?.place;
    // A grid places what names a cell of it.
    let held = !place.absolute && (stack.direction != Direction::Grid || place.cell.is_some());
    held.then_some(stack)
}

/// The layers that take constraints where `id` is given them: the layer, or what a group holds,
/// each for its place in the frame around it. None outside frames, in an instance, or where auto
/// layout places it.
#[must_use]
pub fn constrained(page: &Page, id: u32) -> Vec<u32> {
    fn leaves(layer: &Layer, found: &mut Vec<u32>) {
        if layer.fits_children {
            for child in &layer.children {
                leaves(child, found);
            }
        } else {
            found.push(layer.id);
        }
    }
    let Some(layer) = page.layer(id).filter(|layer| !layer.in_instance) else {
        return Vec::new();
    };
    // The layer, or the outermost group it is in, is what the frame holds.
    let mut held = layer;
    let frame = loop {
        match page.parent_of(held.id) {
            Some(parent) if parent.fits_children => held = parent,
            Some(parent) => break parent,
            None => return Vec::new(),
        }
    };
    let flowed = frame.stack.is_some() && !held.place.absolute;
    if flowed || !matches!(frame.kind.as_str(), "Frame" | "Symbol") {
        return Vec::new();
    }
    let mut found = Vec::new();
    leaves(layer, &mut found);
    found
}

/// Where among its siblings a layer of a stack's flow comes when dragged to a page point: after
/// those whose middle the point has passed, line by line where the stack wraps.
#[must_use]
pub fn drop_index(page: &Page, id: u32, [x, y]: [f64; 2]) -> Option<usize> {
    let stack = flow_of(page, id).filter(|stack| stack.direction != Direction::Grid)?;
    let parent = page.parent_of(id)?;
    let (_, world) = page.with_world(parent.id)?;
    let (x, y) = world.inverse()?.apply(x, y);
    let point = [x, y];
    let main = stack.direction.axis();
    // The siblings as they are without the dragged layer, which the index counts.
    let others = parent.children.iter().filter(|child| child.id != id);
    let mut index = None;
    for (at, child) in others.enumerate() {
        if !child.visible || child.place.absolute {
            continue;
        }
        let (start, size) = extent(&child.transform, child.size);
        let low = [child.transform.tx + start[0], child.transform.ty + start[1]];
        let passed = point[main] > low[main] + size[main] / 2.0;
        let before = if stack.wrap && main == 0 {
            y > low[1] + size[1] || (y >= low[1] && passed)
        } else {
            passed
        };
        if before {
            index = Some(at + 1);
        } else if index.is_none() {
            index = Some(at);
            break;
        }
    }
    index
}

/// The turn among its siblings one step on from a layer's in a stack's flow, or one back: past
/// the next shown layer the flow places. None at the end of the flow, and in a grid.
#[must_use]
pub fn step_index(page: &Page, id: u32, on: bool) -> Option<usize> {
    flow_of(page, id).filter(|stack| stack.direction != Direction::Grid)?;
    let siblings = &page.parent_of(id)?.children;
    let at = siblings.iter().position(|child| child.id == id)?;
    let placed = |&to: &usize| siblings[to].visible && !siblings[to].place.absolute;
    if on {
        (at + 1..siblings.len()).find(placed)
    } else {
        (0..at).rev().find(placed)
    }
}

/// The size a text takes: at a width it wraps at, or at its own without one.
pub trait Measure {
    fn text(&mut self, layer: &Layer, width: Option<f64>) -> Option<[f64; 2]>;
}

/// No fonts to measure with: texts keep their size.
pub struct Unmeasured;

impl Measure for Unmeasured {
    fn text(&mut self, _: &Layer, _: Option<f64>) -> Option<[f64; 2]> {
        None
    }
}

/// One layout pass over the layers an edit touches.
pub(crate) struct Pass<'m> {
    measure: &'m mut dyn Measure,
    /// The edited layers and everything around them, whose content may have changed.
    dirty: HashSet<u32>,
    /// What layout changed, with what each layer had before.
    before: Vec<(u32, Property)>,
}

/// Lays out what an edit of the layer `edited` changes in `layers`: the stacks and groups around
/// it, and what they resize. `resized_from` is the size it had before the edit. Returns what
/// changed, with the values from before.
pub(crate) fn reflow(
    layers: &mut [Layer],
    edited: u32,
    resized_from: Option<[f64; 2]>,
    measure: &mut dyn Measure,
) -> Vec<(u32, Property)> {
    let Some(path) = path_to(layers, edited) else {
        return Vec::new();
    };
    let mut ids = Vec::with_capacity(path.len());
    let mut arranges = Vec::with_capacity(path.len());
    let mut siblings: &[Layer] = layers;
    for &index in &path {
        let layer = &siblings[index];
        ids.push(layer.id);
        arranges.push(layer.stack.is_some() || layer.fits_children);
        siblings = &layer.children;
    }
    // From the outermost stack or group that holds the edit without a break, or the layer
    // itself, whose own children follow its size.
    let mut depth = path.len() - 1;
    while depth > 0 && arranges[depth - 1] {
        depth -= 1;
    }
    let mut pass = Pass {
        measure,
        dirty: ids.iter().copied().collect(),
        before: Vec::new(),
    };
    // Before anything reads the size of an edited group from what it holds.
    if let Some(old) = resized_from
        && let Some((&last, above)) = path.split_last()
    {
        let mut siblings = &mut *layers;
        for &index in above {
            siblings = &mut siblings[index].children;
        }
        pass.scale_group(&mut siblings[last], old);
    }
    let mut siblings = layers;
    for &index in &path[..depth] {
        siblings = &mut siblings[index].children;
    }
    let root = &mut siblings[path[depth]];
    let old = match resized_from {
        Some(size) if root.id == edited => size,
        _ => root.size,
    };
    let size = pass.size_of(root, [None, None]);
    pass.resize(root, size);
    pass.arrange(root, old);
    pass.before
}

/// The indices leading to the layer with this id.
fn path_to(layers: &[Layer], id: u32) -> Option<Vec<usize>> {
    layers.iter().enumerate().find_map(|(index, layer)| {
        if layer.id == id {
            return Some(vec![index]);
        }
        path_to(&layer.children, id).map(|mut path| {
            path.insert(0, index);
            path
        })
    })
}

/// Whether a layer's box lies along its parent's axes.
fn upright(transform: &Affine) -> bool {
    transform.b.abs() < 1e-4 && transform.c.abs() < 1e-4
}

/// Where a box of `size` under `transform`'s turn starts from the layer's origin, and how large
/// the box around it is.
fn extent(transform: &Affine, size: [f64; 2]) -> ([f64; 2], [f64; 2]) {
    let [w, h] = size;
    let xs = [
        0.0,
        transform.a * w,
        transform.c * h,
        transform.a * w + transform.c * h,
    ];
    let ys = [
        0.0,
        transform.b * w,
        transform.d * h,
        transform.b * w + transform.d * h,
    ];
    let low = |values: [f64; 4]| values.into_iter().fold(f64::MAX, f64::min);
    let high = |values: [f64; 4]| values.into_iter().fold(f64::MIN, f64::max);
    ([low(xs), low(ys)], [high(xs) - low(xs), high(ys) - low(ys)])
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < PRECISION
}

impl Pass<'_> {
    fn resize(&mut self, layer: &mut Layer, size: [f64; 2]) {
        if close(size[0], layer.size[0]) && close(size[1], layer.size[1]) {
            return;
        }
        self.before.push((layer.id, Property::Size(layer.size)));
        layer.size = size;
    }

    fn move_to(&mut self, layer: &mut Layer, position: [f64; 2]) {
        let old = [layer.transform.tx, layer.transform.ty];
        if close(position[0], old[0]) && close(position[1], old[1]) {
            return;
        }
        self.before.push((layer.id, Property::Position(old)));
        [layer.transform.tx, layer.transform.ty] = position;
    }

    /// Places the children of a layer that has the size it is to have, and had `old`.
    fn arrange(&mut self, layer: &mut Layer, old: [f64; 2]) {
        let resized = !close(old[0], layer.size[0]) || !close(old[1], layer.size[1]);
        if !resized && !self.dirty.contains(&layer.id) {
            return;
        }
        match &layer.stack {
            Some(_) => {
                let solved = self.solve(layer, [Some(layer.size[0]), Some(layer.size[1])]);
                for placed in solved.placed {
                    let child = &mut layer.children[placed.index];
                    let before = child.size;
                    self.resize(child, placed.size);
                    let (start, _) = extent(&child.transform, child.size);
                    self.move_to(child, [placed.at[0] - start[0], placed.at[1] - start[1]]);
                    self.arrange(child, before);
                }
                for child in &mut layer.children {
                    if child.place.absolute {
                        self.constrain(child, old, layer.size);
                    }
                }
            }
            None if layer.fits_children => self.fit(layer),
            None => {
                for child in &mut layer.children {
                    self.constrain(child, old, layer.size);
                }
            }
        }
    }

    /// Moves and sizes a child by its constraints, as its frame's size goes from `old` to `new`.
    fn constrain(&mut self, child: &mut Layer, old: [f64; 2], new: [f64; 2]) {
        let before = child.size;
        let mut position = [child.transform.tx, child.transform.ty];
        let mut size = child.size;
        for axis in 0..2 {
            let delta = new[axis] - old[axis];
            if close(delta, 0.0) {
                continue;
            }
            match child.place.constraints[axis] {
                Constraint::Start => {}
                Constraint::Center => position[axis] += delta / 2.0,
                Constraint::End => position[axis] += delta,
                Constraint::Stretch if upright(&child.transform) => {
                    size[axis] = (size[axis] + delta).max(0.0);
                }
                Constraint::Scale if upright(&child.transform) && old[axis] > 0.0 => {
                    let by = new[axis] / old[axis];
                    position[axis] *= by;
                    size[axis] *= by;
                }
                Constraint::Stretch | Constraint::Scale => {}
            }
        }
        self.resize(child, size);
        self.move_to(child, position);
        self.scale_group(child, before);
        self.arrange(child, before);
    }

    /// Scales what a group holds where it is given another size than `old` from outside, by hand
    /// or by its constraints. A child that is turned keeps its size, and only moves.
    fn scale_group(&mut self, group: &mut Layer, old: [f64; 2]) {
        if !group.fits_children {
            return;
        }
        let by: [f64; 2] = std::array::from_fn(|axis| {
            if old[axis] > 0.0 {
                group.size[axis] / old[axis]
            } else {
                1.0
            }
        });
        if close(by[0], 1.0) && close(by[1], 1.0) {
            return;
        }
        for child in &mut group.children {
            let before = child.size;
            let position = [child.transform.tx * by[0], child.transform.ty * by[1]];
            let size = if upright(&child.transform) {
                [before[0] * by[0], before[1] * by[1]]
            } else {
                before
            };
            self.resize(child, size);
            self.move_to(child, position);
            self.scale_group(child, before);
            self.arrange(child, before);
        }
    }

    /// Fits a group to its children, which stay where they are on the page.
    fn fit(&mut self, group: &mut Layer) {
        for child in &mut group.children {
            let old = child.size;
            let size = self.size_of(child, [None, None]);
            self.resize(child, size);
            self.arrange(child, old);
        }
        let Some((low, size)) = held_box(group) else {
            boolean::refresh(group);
            return;
        };
        if !close(low[0], 0.0) || !close(low[1], 0.0) {
            let (x, y) = group.transform.apply(low[0], low[1]);
            self.move_to(group, [x, y]);
            for child in &mut group.children {
                let at = [child.transform.tx - low[0], child.transform.ty - low[1]];
                self.move_to(child, at);
            }
        }
        self.resize(group, size);
        boolean::refresh(group);
    }
}

/// The box a group is fitted to, in its own space: that around what it holds, or that of the
/// result where it is a boolean operation which leaves anything.
pub(super) fn held_box(group: &Layer) -> Option<([f64; 2], [f64; 2])> {
    boolean::bounds(group).or_else(|| union(&group.children))
}

/// The box around the visible children, in their parent's coordinates: its corner and size.
fn union(children: &[Layer]) -> Option<([f64; 2], [f64; 2])> {
    let mut bounds: Option<[f64; 4]> = None;
    for child in children.iter().filter(|child| child.visible) {
        let (start, size) = extent(&child.transform, child.size);
        let [x, y] = [child.transform.tx + start[0], child.transform.ty + start[1]];
        let of = [x, y, x + size[0], y + size[1]];
        bounds = Some(bounds.map_or(of, |b| {
            [
                b[0].min(of[0]),
                b[1].min(of[1]),
                b[2].max(of[2]),
                b[3].max(of[3]),
            ]
        }));
    }
    bounds.map(|[left, top, right, bottom]| ([left, top], [right - left, bottom - top]))
}

#[cfg(test)]
mod tests;
