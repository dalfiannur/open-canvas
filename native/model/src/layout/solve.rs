//! How large a layer is to be, and where a stack puts its children.

use super::{Across, Direction, Justify, Pass, Stack, close, extent, union, upright};
use crate::document::Layer;

/// A child's box in its frame: where it starts, and the layer's own size in it.
pub(super) struct Placed {
    pub(super) index: usize,
    pub(super) at: [f64; 2],
    pub(super) size: [f64; 2],
}

pub(super) struct Solved {
    /// The frame's size, its hugging sides following the children.
    pub(super) size: [f64; 2],
    pub(super) placed: Vec<Placed>,
}

/// A child in the flow, with the box it takes along the stack's axes.
struct Item {
    index: usize,
    /// The box around the layer: the layer's size, unless it is turned.
    outer: [f64; 2],
    /// The layer's own size.
    size: [f64; 2],
    grow: bool,
    across: Across,
    /// The thickness of a line, which its box stands below.
    above: f64,
}

impl Item {
    /// Takes a size along the stack's axes.
    fn take(&mut self, size: [f64; 2]) {
        self.size = size;
        self.outer = [size[0], size[1] + self.above];
    }
}

pub(super) fn clamp(value: f64, min: Option<f64>, max: Option<f64>) -> f64 {
    let value = max.map_or(value, |max| value.min(max));
    min.map_or(value, |min| value.max(min))
}

/// The padding with the room inside strokes take.
pub(super) fn padding(layer: &Layer, stack: &Stack) -> [f64; 4] {
    let mut padding = stack.padding;
    if let Some(room) = stack.strokes
        && !layer.strokes.is_empty()
    {
        let sides = match room.sides {
            Some(sides) if room.weight.to_bits() == layer.stroke_weight.to_bits() => sides,
            _ => [f64::from(layer.stroke_weight); 4],
        };
        for (side, weight) in padding.iter_mut().zip(sides) {
            *side += weight;
        }
    }
    padding
}

impl Pass<'_> {
    /// The size a layer takes where `imposed` does not decide a side.
    pub(super) fn size_of(&mut self, layer: &Layer, imposed: [Option<f64>; 2]) -> [f64; 2] {
        let mut size = [
            imposed[0].unwrap_or(layer.size[0]),
            imposed[1].unwrap_or(layer.size[1]),
        ];
        let dirty = self.dirty.contains(&layer.id);
        let narrowed = !close(size[0], layer.size[0]);
        if !dirty && !narrowed && close(size[1], layer.size[1]) {
            return layer.size;
        }
        if let Some(stack) = &layer.stack {
            let solved = self.solve(layer, imposed);
            for axis in 0..2 {
                if imposed[axis].is_none() && stack.hug[axis] {
                    size[axis] = solved.size[axis];
                }
            }
        } else if let Some(text) = &layer.text {
            if text.auto_width && imposed[0].is_none() && dirty {
                if let Some(measured) = self.measure.text(layer, None) {
                    size = [measured[0], imposed[1].unwrap_or(measured[1])];
                }
            } else if text.auto_height
                && imposed[1].is_none()
                && (dirty || narrowed)
                && let Some(measured) = self.measure.text(layer, Some(size[0]))
            {
                size[1] = measured[1];
            }
        } else if layer.fits_children
            && dirty
            && let Some((_, fitted)) = union(&layer.children)
        {
            size = [
                imposed[0].unwrap_or(fitted[0]),
                imposed[1].unwrap_or(fitted[1]),
            ];
        }
        for (axis, side) in size.iter_mut().enumerate() {
            *side = clamp(*side, layer.place.min[axis], layer.place.max[axis]);
        }
        size
    }

    /// Lays out the flow of a stack whose sides `imposed` decides, where it does.
    pub(super) fn solve(&mut self, frame: &Layer, imposed: [Option<f64>; 2]) -> Solved {
        let Some(stack) = frame.stack.as_deref() else {
            return Solved {
                size: frame.size,
                placed: Vec::new(),
            };
        };
        if stack.direction == Direction::Grid {
            return self.solve_grid(frame, stack, imposed);
        }
        let main = stack.direction.axis();
        let cross = 1 - main;
        let [top, right, bottom, left] = padding(frame, stack);
        let start = [left, top];
        let pad = [left + right, top + bottom];
        let fixed: [Option<f64>; 2] = std::array::from_fn(|axis| {
            imposed[axis].or_else(|| (!stack.hug[axis]).then_some(frame.size[axis]))
        });
        let inner = [0, 1].map(|axis| fixed[axis].map(|side| side - pad[axis]));
        let wraps = stack.wrap && main == 0 && inner[0].is_some();

        let mut items: Vec<Item> = frame
            .children
            .iter()
            .enumerate()
            .filter(|(_, child)| child.visible && !child.place.absolute)
            .map(|(index, child)| {
                let turned = !upright(&child.transform);
                // A line or vector with no extent along a side has none to fill there.
                let flat = |axis: usize| {
                    matches!(child.kind.as_str(), "Line" | "Vector") && close(child.size[axis], 0.0)
                };
                let across = child.place.align.unwrap_or(stack.align);
                let size = self.size_of(child, [None, None]);
                // A line is drawn above its box, which has no height.
                let above = if stack.counts_strokes && child.kind == "Line" && !turned {
                    f64::from(child.stroke_weight)
                } else {
                    0.0
                };
                let mut outer = extent(&child.transform, size).1;
                outer[1] += above;
                Item {
                    index,
                    outer,
                    size,
                    above,
                    // There is nothing to fill along a side that follows the children.
                    grow: child.place.grow && !turned && !flat(main) && inner[main].is_some(),
                    across: match across {
                        Across::Fill if turned => Across::Start,
                        // It stands where the frame aligns the others.
                        Across::Fill if flat(cross) => match stack.align {
                            Across::Fill => Across::Start,
                            align => align,
                        },
                        across => across,
                    },
                }
            })
            .collect();

        // A column's widths decide its children's heights, so they come first.
        if main == 1 {
            let width = inner[0].unwrap_or_else(|| widest(&items, 0));
            for item in &mut items {
                if item.across == Across::Fill {
                    let child = &frame.children[item.index];
                    let filled = clamp(width.max(1.0), child.place.min[0], child.place.max[0]);
                    item.take(self.size_of(child, [Some(filled), None]));
                }
            }
        }

        let lines = if wraps {
            break_lines(&items, frame, stack.gap, inner[0].unwrap_or_default())
        } else {
            std::iter::once(0..items.len()).collect()
        };
        let gap = if matches!(stack.justify, Justify::Between | Justify::Evenly) {
            0.0
        } else {
            stack.gap
        };
        if let Some(room) = inner[main] {
            for line in &lines {
                share(&mut items[line.clone()], frame, main, room, gap);
            }
        }
        // A row's widths are set, so the heights they give follow.
        if main == 0 {
            for item in &mut items {
                if item.grow {
                    let child = &frame.children[item.index];
                    item.take(self.size_of(child, [Some(item.size[0]), None]));
                }
            }
        }

        // What the lines take, and the frame's sides that follow them.
        let spans: Vec<[f64; 2]> = lines
            .iter()
            .map(|line| {
                let line = &items[line.clone()];
                let along = line.iter().map(|item| item.outer[main]).sum::<f64>()
                    + gap * count(line.len().saturating_sub(1));
                [along, widest(line, cross)]
            })
            .collect();
        let line_gaps = stack.line_gap * count(lines.len().saturating_sub(1));
        let mut content = [0.0; 2];
        content[main] = spans.iter().map(|span| span[0]).fold(0.0, f64::max);
        content[cross] = spans.iter().map(|span| span[1]).sum::<f64>() + line_gaps;
        let size: [f64; 2] = std::array::from_fn(|axis| {
            fixed[axis].unwrap_or_else(|| {
                // A frame with nothing in its flow keeps the size it has.
                if items.is_empty() {
                    return frame.size[axis];
                }
                let hugged = (content[axis] + pad[axis]).max(0.0);
                clamp(hugged, frame.place.min[axis], frame.place.max[axis])
            })
        });
        let inner = [size[0] - pad[0], size[1] - pad[1]];

        // Where the lines stand across.
        let free = inner[cross] - content[cross];
        let (mut line_start, mut between_lines) = (start[cross], stack.line_gap);
        if wraps {
            if stack.spread_lines && lines.len() > 1 {
                between_lines += free / count(lines.len() - 1);
            } else {
                line_start += match stack.align {
                    Across::Center => free / 2.0,
                    Across::End => free,
                    Across::Start | Across::Fill => 0.0,
                };
            }
        }

        let mut placed = Vec::with_capacity(items.len());
        for (line, span) in lines.iter().zip(&spans) {
            let height = if wraps { span[1] } else { inner[cross] };
            let free = inner[main] - span[0];
            let (mut at, mut between) = (start[main], gap);
            match stack.justify {
                Justify::Start => {}
                Justify::Center => at += free / 2.0,
                Justify::End => at += free,
                // Children that overflow are spread too, over each other.
                Justify::Between | Justify::Evenly if line.len() > 1 => {
                    between = free / count(line.len() - 1);
                }
                Justify::Evenly if !wraps => at += free / 2.0,
                Justify::Between | Justify::Evenly => {}
            }
            for item in &mut items[line.clone()] {
                let child = &frame.children[item.index];
                if item.across == Across::Fill {
                    let filled = clamp(
                        height.max(1.0),
                        child.place.min[cross],
                        child.place.max[cross],
                    );
                    if !close(filled, item.size[cross]) {
                        let mut imposed = [None; 2];
                        imposed[cross] = Some(filled);
                        imposed[main] = Some(item.size[main]);
                        item.take(self.size_of(child, imposed));
                    }
                }
                let mut position = [0.0; 2];
                position[main] = at;
                position[cross] = line_start
                    + match item.across {
                        Across::Start | Across::Fill => 0.0,
                        Across::Center => (height - item.outer[cross]) / 2.0,
                        Across::End => height - item.outer[cross],
                    };
                position[1] += item.above;
                placed.push(Placed {
                    index: item.index,
                    at: position,
                    size: item.size,
                });
                at += item.outer[main] + between;
            }
            line_start += height + between_lines;
        }
        Solved { size, placed }
    }
}

#[expect(clippy::cast_precision_loss, reason = "a frame's children are few")]
fn count(items: usize) -> f64 {
    items as f64
}

fn widest(items: &[Item], axis: usize) -> f64 {
    items
        .iter()
        .map(|item| item.outer[axis])
        .fold(0.0, f64::max)
}

/// The lines a wrapping row breaks into: each holds what fits, and at least one child.
fn break_lines(items: &[Item], frame: &Layer, gap: f64, room: f64) -> Vec<std::ops::Range<usize>> {
    let mut lines = Vec::new();
    let (mut from, mut used) = (0, 0.0);
    for (at, item) in items.iter().enumerate() {
        // A child that fills counts for as little as it may be.
        let width = if item.grow {
            frame.children[item.index].place.min[0].unwrap_or(1.0)
        } else {
            item.outer[0]
        };
        if at > from && used + gap + width > room + super::PRECISION {
            lines.push(from..at);
            (from, used) = (at, width);
        } else if at > from {
            used += gap + width;
        } else {
            used = width;
        }
    }
    lines.push(from..items.len());
    lines
}

/// Shares a line's room among the children that fill it, equally within what each allows.
fn share(line: &mut [Item], frame: &Layer, main: usize, room: f64, gap: f64) {
    let taken: f64 = line
        .iter()
        .filter(|item| !item.grow)
        .map(|item| item.outer[main])
        .sum();
    let mut free = room - taken - gap * count(line.len().saturating_sub(1));
    let mut open: Vec<usize> = (0..line.len()).filter(|&at| line[at].grow).collect();
    while !open.is_empty() {
        let each = free / count(open.len());
        let held = |at: usize| {
            let place = &frame.children[line[at].index].place;
            clamp(each.max(1.0), place.min[main], place.max[main])
        };
        // What the limits add to or take from equal shares decides which side is settled first.
        let excess: f64 = open.iter().map(|&at| held(at) - each).sum();
        let settled: Vec<(usize, f64)> = open
            .iter()
            .map(|&at| (at, held(at)))
            .filter(|&(_, side)| {
                close(excess, 0.0) || (excess > 0.0 && side > each) || (excess < 0.0 && side < each)
            })
            .collect();
        for &(at, side) in &settled {
            let mut size = line[at].size;
            size[main] = side;
            line[at].take(size);
            free -= side;
        }
        open.retain(|at| !settled.iter().any(|(done, _)| done == at));
    }
}
