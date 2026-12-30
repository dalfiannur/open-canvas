//! A grid: how large its columns and rows are, and where its children stand in the cells they
//! make.

use std::ops::Range;

use super::{
    Across, Cell, Direction, Pass, Stack, Track, TrackSize,
    solve::{Placed, Solved, clamp, padding},
    upright,
};
use crate::document::{Layer, Page};

/// The columns and rows a child of a grid covers, if the cell it names is one of its frame's.
fn covered(stack: &Stack, cell: Cell) -> Option<[Range<usize>; 2]> {
    let from = |tracks: &[Track], id: u64, span: usize| {
        let at = tracks.iter().position(|track| track.id == id)?;
        Some(at..(at + span).min(tracks.len()))
    };
    Some([
        from(&stack.columns, cell.column, cell.span[0])?,
        from(&stack.rows, cell.row, cell.span[1])?,
    ])
}

/// How large each column, or each row, is: in `room`, or around what stands in them without one.
/// `held` is what each child takes along this side, and the tracks it covers.
fn sizes(tracks: &[Track], room: Option<f64>, gap: f64, held: &[(Range<usize>, f64)]) -> Vec<f64> {
    // What each track's own children need, and then what a child across several is short of,
    // which the hugging ones among them make up.
    let mut content = vec![0.0_f64; tracks.len()];
    for (range, size) in held.iter().filter(|(range, _)| range.len() == 1) {
        content[range.start] = content[range.start].max(*size);
    }
    for (range, size) in held.iter().filter(|(range, _)| range.len() > 1) {
        let hugging: Vec<usize> = range
            .clone()
            .filter(|&at| tracks[at].size == TrackSize::Hug)
            .collect();
        let taken: f64 = content[range.clone()].iter().sum::<f64>() + gap * count(range.len() - 1);
        if *size > taken && !hugging.is_empty() {
            let each = (size - taken) / count(hugging.len());
            for at in hugging {
                content[at] += each;
            }
        }
    }
    let shares = |size: TrackSize| match size {
        TrackSize::Flex(share) => share.max(0.0),
        TrackSize::Fixed(_) | TrackSize::Hug => 0.0,
    };
    let own = |at: usize| match tracks[at].size {
        TrackSize::Fixed(size) => size,
        TrackSize::Hug => content[at],
        TrackSize::Flex(_) => 0.0,
    };
    let total: f64 = tracks.iter().map(|track| shares(track.size)).sum();
    // One share: of the room left, or what the fullest share needs where the frame follows.
    let share = match room {
        Some(room) => {
            let taken: f64 = (0..tracks.len()).map(own).sum();
            let gaps = gap * count(tracks.len().saturating_sub(1));
            (room - taken - gaps).max(0.0) / total.max(1.0)
        }
        None => (0..tracks.len())
            .filter(|&at| shares(tracks[at].size) > 0.0)
            .map(|at| content[at] / shares(tracks[at].size))
            .fold(0.0, f64::max),
    };
    (0..tracks.len())
        .map(|at| own(at) + share * shares(tracks[at].size))
        .collect()
}

/// Where each track starts and how large it is, from `origin`.
fn lines(sizes: &[f64], gap: f64, origin: f64) -> Vec<[f64; 2]> {
    let mut at = origin;
    sizes
        .iter()
        .map(|&size| {
            let line = [at, size];
            at += size + gap;
            line
        })
        .collect()
}

/// Where the tracks a child covers start, and how far they reach.
fn across(lines: &[[f64; 2]], range: &Range<usize>) -> [f64; 2] {
    let [start, _] = lines[range.start];
    let [last, size] = lines[range.end - 1];
    [start, last + size - start]
}

#[expect(clippy::cast_precision_loss, reason = "a grid has few tracks")]
fn count(tracks: usize) -> f64 {
    tracks as f64
}

/// A child in a cell.
struct Item {
    index: usize,
    covers: [Range<usize>; 2],
    /// The layer's own size.
    size: [f64; 2],
    fill: [bool; 2],
}

impl Item {
    /// The box around the layer, which is its size unless it is turned.
    fn outer(&self, frame: &Layer) -> [f64; 2] {
        super::extent(&frame.children[self.index].transform, self.size).1
    }
}

impl Pass<'_> {
    pub(super) fn solve_grid(
        &mut self,
        frame: &Layer,
        stack: &Stack,
        imposed: [Option<f64>; 2],
    ) -> Solved {
        let [top, right, bottom, left] = padding(frame, stack);
        let start = [left, top];
        let pad = [left + right, top + bottom];
        let fixed: [Option<f64>; 2] = std::array::from_fn(|axis| {
            imposed[axis].or_else(|| (!stack.hug[axis]).then_some(frame.size[axis]))
        });
        let room = [0, 1].map(|axis| fixed[axis].map(|side| side - pad[axis]));
        let tracks = [&stack.columns, &stack.rows];
        let gaps = [stack.gap, stack.line_gap];

        let mut items: Vec<Item> = frame
            .children
            .iter()
            .enumerate()
            .filter(|(_, child)| child.visible && !child.place.absolute)
            .filter_map(|(index, child)| {
                let covers = covered(stack, child.place.cell?)?;
                let turned = !upright(&child.transform);
                Some(Item {
                    index,
                    covers,
                    size: self.size_of(child, [None, None]),
                    // Filled as a row's child is: by growing across, by stretching down.
                    fill: [
                        child.place.grow && !turned,
                        child.place.align == Some(Across::Fill) && !turned,
                    ],
                })
            })
            .collect();

        // Widths decide heights, so the columns come first.
        let mut cells: [Vec<[f64; 2]>; 2] = [Vec::new(), Vec::new()];
        for axis in 0..2 {
            let held: Vec<_> = items
                .iter()
                .map(|item| (item.covers[axis].clone(), item.outer(frame)[axis]))
                .collect();
            let sizes = sizes(tracks[axis], room[axis], gaps[axis], &held);
            cells[axis] = lines(&sizes, gaps[axis], start[axis]);
            for item in &mut items {
                if item.fill[axis] {
                    let child = &frame.children[item.index];
                    let [_, side] = across(&cells[axis], &item.covers[axis]);
                    let mut given = [None; 2];
                    given[axis] = Some(clamp(
                        side.max(1.0),
                        child.place.min[axis],
                        child.place.max[axis],
                    ));
                    // Its width stays what its column gave it.
                    if axis == 1 && item.fill[0] {
                        given[0] = Some(item.size[0]);
                    }
                    item.size = self.size_of(child, given);
                }
            }
        }

        let size: [f64; 2] = std::array::from_fn(|axis| {
            fixed[axis].unwrap_or_else(|| {
                let Some(&[last, side]) = cells[axis].last() else {
                    return frame.size[axis];
                };
                let hugged = (last + side - start[axis] + pad[axis]).max(0.0);
                clamp(hugged, frame.place.min[axis], frame.place.max[axis])
            })
        });
        let placed = items
            .iter()
            .map(|item| {
                let child = &frame.children[item.index];
                let outer = item.outer(frame);
                Placed {
                    index: item.index,
                    at: std::array::from_fn(|axis| {
                        let [from, side] = across(&cells[axis], &item.covers[axis]);
                        // A child larger than its cell reaches past it.
                        from + match child.place.cell_align[axis] {
                            Across::Start | Across::Fill => 0.0,
                            Across::Center => (side - outer[axis]) / 2.0,
                            Across::End => side - outer[axis],
                        }
                    }),
                    size: item.size,
                }
            })
            .collect();
        Solved { size, placed }
    }
}

/// The cell a grid's child is dragged to when the pointer is at a page point, as the ids of its
/// row and column: an empty place, or that of a child spanning as much, to trade with. None
/// where the child is already there or cannot go.
#[must_use]
pub fn drop_cell(page: &Page, id: u32, [x, y]: [f64; 2]) -> Option<[u64; 2]> {
    let parent = page.parent_of(id)?;
    let stack = parent
        .stack
        .as_deref()
        .filter(|stack| stack.direction == Direction::Grid)?;
    let layer = page.layer(id)?;
    let cell = layer.place.cell.filter(|_| !layer.place.absolute)?;
    let (_, world) = page.with_world(parent.id)?;
    let (x, y) = world.inverse()?.apply(x, y);
    let [top, right, bottom, left] = padding(parent, stack);
    let flow = || {
        parent
            .children
            .iter()
            .filter(|child| child.visible && !child.place.absolute)
            .filter_map(|child| Some((child, covered(stack, child.place.cell?)?)))
    };
    let sides = [
        (
            &stack.columns,
            stack.gap,
            left,
            parent.size[0] - left - right,
        ),
        (
            &stack.rows,
            stack.line_gap,
            top,
            parent.size[1] - top - bottom,
        ),
    ];
    let mut at = [0; 2];
    for (axis, (tracks, gap, origin, room)) in sides.into_iter().enumerate() {
        let held: Vec<_> = flow()
            .map(|(child, covers)| {
                let outer = super::extent(&child.transform, child.size).1;
                (covers[axis].clone(), outer[axis])
            })
            .collect();
        let cells = lines(&sizes(tracks, Some(room), gap, &held), gap, origin);
        // The first track the point has not passed the middle of the gap after.
        let point = [x, y][axis];
        let found = cells
            .iter()
            .position(|&[from, side]| point < from + side + gap / 2.0)
            .unwrap_or(cells.len().checked_sub(1)?);
        // A child across several tracks starts no later than lets them all be.
        at[axis] = found.min(tracks.len().saturating_sub(cell.span[axis]));
    }
    enter(parent, stack, id, cell, at)
}

/// The cell beside the one a grid's child stands in, by a step of -1, 0, or 1 across and down, as
/// the ids of its row and column. None past the grid's edge or where the child cannot go.
#[must_use]
pub fn step_cell(page: &Page, id: u32, step: [i8; 2]) -> Option<[u64; 2]> {
    let parent = page.parent_of(id)?;
    let stack = parent
        .stack
        .as_deref()
        .filter(|stack| stack.direction == Direction::Grid)?;
    let layer = page.layer(id)?;
    let cell = layer.place.cell.filter(|_| !layer.place.absolute)?;
    let covers = covered(stack, cell)?;
    let tracks = [stack.columns.len(), stack.rows.len()];
    let mut at = [0; 2];
    for axis in 0..2 {
        at[axis] = covers[axis]
            .start
            .checked_add_signed(isize::from(step[axis]))
            .filter(|&start| start + cell.span[axis] <= tracks[axis])?;
    }
    enter(parent, stack, id, cell, at)
}

/// The cell at a column and row, as the ids of its row and column, if the child of `cell` can
/// start there: in an empty place, or that of a child spanning as much, to trade with. None where
/// the child is already there.
fn enter(parent: &Layer, stack: &Stack, id: u32, cell: Cell, at: [usize; 2]) -> Option<[u64; 2]> {
    let target = [stack.rows[at[1]].id, stack.columns[at[0]].id];
    if target == [cell.row, cell.column] {
        return None;
    }
    let area = [at[0]..at[0] + cell.span[0], at[1]..at[1] + cell.span[1]];
    let overlap = |a: &Range<usize>, b: &Range<usize>| a.start < b.end && b.start < a.end;
    let mut in_the_way = parent
        .children
        .iter()
        .filter(|child| child.id != id && child.visible && !child.place.absolute)
        .filter_map(|child| Some((child, covered(stack, child.place.cell?)?)))
        .filter(|(_, covers)| overlap(&covers[0], &area[0]) && overlap(&covers[1], &area[1]));
    let free = match in_the_way.next() {
        None => true,
        Some((other, _)) => {
            in_the_way.next().is_none()
                && other.place.cell.is_some_and(|other| {
                    other.span == cell.span && [other.row, other.column] == target
                })
        }
    };
    free.then_some(target)
}
