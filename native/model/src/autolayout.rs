//! Making a frame's layers its auto layout's: the settings that leave them about where they are.

use crate::{
    align::bounds,
    clipboard::in_order,
    create::NewLayer,
    document::{Document, Layer, Page},
    history::{History, PaintList, PaintSlot, Property},
    layout::{Across, Direction, Justify, Measure, Sizing, Stack, flow_of},
    remove::Refusal,
    snap::Area,
};

/// How near in layout units edges or middles are to be one line.
const ABOUT: f64 = 1.0;

/// The auto layout a frame's layers already stand in, as near as one can say, and the turn each
/// takes in it.
#[derive(Debug, Clone, PartialEq)]
pub struct Inferred {
    pub stack: Box<Stack>,
    pub order: Vec<u32>,
}

fn middle([low, high]: Area, axis: usize) -> f64 {
    f64::midpoint(low[axis], high[axis])
}

/// The boxes by their middles along `axis`, then across it.
fn along(boxes: &[(u32, Area)], axis: usize) -> Vec<(u32, Area)> {
    let mut sorted = boxes.to_vec();
    sorted.sort_by(|&(_, a), &(_, b)| {
        middle(a, axis)
            .total_cmp(&middle(b, axis))
            .then(middle(a, 1 - axis).total_cmp(&middle(b, 1 - axis)))
    });
    sorted
}

/// The smallest gap between neighbours along `axis`; negative where they overlap on it, and none
/// for fewer than two.
fn smallest_gap(boxes: &[(u32, Area)], axis: usize) -> Option<f64> {
    along(boxes, axis)
        .windows(2)
        .map(|pair| pair[1].1[0][axis] - pair[0].1[1][axis])
        .min_by(f64::total_cmp)
}

/// Where the boxes stand across a stack along `main`: by the line they share there.
fn across(boxes: &[(u32, Area)], main: usize) -> Across {
    let axis = 1 - main;
    let shared = |at: fn(Area, usize) -> f64| {
        boxes
            .windows(2)
            .all(|pair| (at(pair[0].1, axis) - at(pair[1].1, axis)).abs() <= ABOUT)
    };
    if shared(|[low, _], axis| low[axis]) {
        Across::Start
    } else if shared(middle) {
        Across::Center
    } else if shared(|[_, high], axis| high[axis]) {
        Across::End
    } else {
        Across::Start
    }
}

/// The settings that stack a frame's shown layers about as they are: in a row where they are
/// further apart across than down, as `inferDirection` in `@open-pencil/core` has it, with the
/// smallest gap between them, and the room around them as padding.
#[must_use]
pub fn inferred(frame: &Layer) -> Inferred {
    let boxes: Vec<(u32, Area)> = frame
        .children
        .iter()
        .filter(|child| child.visible)
        .map(|child| (child.id, bounds(child, &child.transform)))
        .collect();
    let apart = |axis| smallest_gap(&boxes, axis).unwrap_or(0.0);
    let main = usize::from(!(boxes.len() > 1 && apart(0) > apart(1)));
    let direction = if main == 0 {
        Direction::Horizontal
    } else {
        Direction::Vertical
    };
    let gap = apart(main).max(0.0).round();
    // Left, top, right, bottom of what is held.
    let held = boxes.iter().map(|&(_, area)| area).reduce(|a, b| {
        [
            [a[0][0].min(b[0][0]), a[0][1].min(b[0][1])],
            [a[1][0].max(b[1][0]), a[1][1].max(b[1][1])],
        ]
    });
    let padding = held.map_or([0.0; 4], |[[left, top], [right, bottom]]| {
        let [width, height] = frame.size;
        [top, width - right, height - bottom, left].map(|room| room.max(0.0).round())
    });
    // Hidden layers follow the ones that set the turns.
    let order = along(&boxes, main)
        .into_iter()
        .map(|(id, _)| id)
        .chain(
            frame
                .children
                .iter()
                .filter(|child| !child.visible)
                .map(|child| child.id),
        )
        .collect();
    let stack = Box::new(Stack {
        direction,
        wrap: false,
        gap,
        line_gap: gap,
        columns: Vec::new(),
        rows: Vec::new(),
        padding,
        justify: Justify::Start,
        align: across(&boxes, main),
        spread_lines: false,
        // An empty frame keeps its size.
        hug: [!boxes.is_empty(); 2],
        strokes: None,
        counts_strokes: false,
    });
    Inferred { stack, order }
}

impl Document {
    /// Whether a layer of a page is a frame or component whose auto layout can be set.
    ///
    /// # Errors
    /// Why it cannot be.
    pub fn stackable(&self, page: usize, id: u32) -> Result<(), Refusal> {
        let missing = || Refusal::Failed("there is no such layer".into());
        let shown = self.pages.get(page).ok_or_else(missing)?;
        let layer = shown.layer(id).ok_or_else(missing)?;
        if layer.in_instance {
            return Err(Refusal::InsideInstance);
        }
        if layer.fits_children || !matches!(layer.kind.as_str(), "Frame" | "Symbol") {
            return Err(Refusal::NotFramed(layer.name.clone()));
        }
        Ok(())
    }
}

impl History {
    /// Gives a stackable frame the auto layout its layers already stand in, and their turns in
    /// it, as one step. False where there is no such frame or it has one.
    pub fn add_stack(
        &mut self,
        pages: &mut [Page],
        page: usize,
        id: u32,
        measure: &mut dyn Measure,
    ) -> bool {
        let Some(frame) = pages.get(page).and_then(|shown| shown.layer(id)) else {
            return false;
        };
        if frame.stack.is_some() {
            return false;
        }
        let Inferred { stack, order } = inferred(frame);
        self.seal();
        let mark = self.mark();
        for (turn, child) in order.into_iter().enumerate() {
            self.set(pages, page, child, &Property::Order(turn), measure);
        }
        let added = self.set(pages, page, id, &Property::Stack(Some(stack)), measure);
        self.join(mark, false);
        self.seal();
        added
    }

    /// [`History::wrap`] in a frame that stacks them.
    ///
    /// # Errors
    /// Why they cannot be wrapped.
    pub fn wrap_in_stack(
        &mut self,
        document: &mut Document,
        page: usize,
        ids: &[u32],
        measure: &mut dyn Measure,
    ) -> Result<u32, Refusal> {
        self.seal();
        let mark = self.mark();
        let id = self.wrap(document, page, ids, measure)?;
        // `add_stack` seals what it does into a step of its own, which joins the frame's.
        self.add_stack(&mut document.pages, page, id, measure);
        self.join(mark, false);
        self.seal();
        Ok(id)
    }

    /// Puts layers of a page into a new frame that paints nothing, where the topmost of them
    /// is, as one step. Returns the frame.
    ///
    /// # Errors
    /// Why they cannot be wrapped.
    pub fn wrap(
        &mut self,
        document: &mut Document,
        page: usize,
        ids: &[u32],
        measure: &mut dyn Measure,
    ) -> Result<u32, Refusal> {
        let missing = || Refusal::Failed("there is no such layer".into());
        let shown = document.pages.get(page).ok_or_else(missing)?;
        let layers = in_order(shown, ids);
        let &top = layers.last().ok_or_else(missing)?;
        let parent = shown.parent_of(top).map(|holder| holder.id);
        // The frame takes one cell of a grid, not one for each.
        match document.movable(page, &layers, parent) {
            Ok(()) | Err(Refusal::GridFull(_)) => {}
            Err(refusal) => return Err(refusal),
        }
        let siblings = match parent.and_then(|parent| shown.layer(parent)) {
            Some(holder) => &holder.children,
            None => &shown.layers,
        };
        let before = siblings
            .iter()
            .skip_while(|layer| layer.id != top)
            .find(|layer| !layers.contains(&layer.id))
            .map(|layer| layer.id);
        let place = shown.layer(top).ok_or_else(missing)?.place;
        let [left, upper, right, lower] =
            crate::group::bounds(shown, parent, &layers).ok_or_else(missing)?;
        // Where each stands in the frame: a parent's auto layout moves the frame before the
        // layers are in it, so this cannot be read off the page then.
        let offsets: Vec<(u32, [f64; 2])> = layers
            .iter()
            .filter_map(|&id| {
                let at = shown.layer(id)?.transform;
                Some((id, [at.tx - left, at.ty - upper]))
            })
            .collect();
        let frame = document.create_standing(
            page,
            parent,
            NewLayer::Frame,
            [left, upper],
            Some([right - left, lower - upper]),
            Some(place),
            0.0,
            None,
            measure,
        )?;
        let (id, filled) = (frame.id, frame.fills.len());
        self.seal();
        let mark = self.mark();
        let pages = &mut document.pages;
        self.append(pages, page, parent, frame, measure);
        if before.is_some() {
            self.relocate(pages, page, id, parent, before, measure);
        }
        for (layer, offset) in offsets {
            self.relocate(pages, page, layer, Some(id), None, measure);
            self.set(pages, page, layer, &Property::Position(offset), measure);
        }
        for index in (0..filled).rev() {
            let fill = PaintSlot {
                list: PaintList::Fills,
                index,
                held: None,
            };
            self.set(pages, page, id, &Property::Paint(fill), measure);
        }
        self.join(mark, false);
        self.seal();
        Ok(id)
    }
}

/// How a side of a layer in auto layout, or of a frame that has it, comes by its size.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Fixed,
    /// As large as what it holds, or a text's characters.
    Hug,
    /// As large as the room its frame leaves it.
    Fill,
}

/// The row or column whose flow holds the layer: the one it can fill.
fn row_or_column(page: &Page, id: u32) -> Option<&Stack> {
    flow_of(page, id).filter(|stack| stack.direction != Direction::Grid)
}

fn hugging(layer: &Layer) -> Option<[bool; 2]> {
    match (&layer.stack, &layer.text) {
        (Some(stack), _) if stack.direction != Direction::Grid => Some(stack.hug),
        (None, Some(text)) => Some([text.auto_width, text.auto_height]),
        _ => None,
    }
}

/// The modes a side of the layer can take, across at `axis` 0 and down at 1.
#[must_use]
pub fn modes(page: &Page, id: u32) -> Vec<Mode> {
    let Some(layer) = page.layer(id).filter(|layer| !layer.in_instance) else {
        return Vec::new();
    };
    let hugs = hugging(layer).is_some().then_some(Mode::Hug);
    let fills = row_or_column(page, id).is_some().then_some(Mode::Fill);
    std::iter::once(Mode::Fixed)
        .chain(hugs)
        .chain(fills)
        .collect()
}

/// The mode the layer's side along `axis` is in.
#[must_use]
pub fn mode_of(page: &Page, id: u32, axis: usize) -> Mode {
    let Some(layer) = page.layer(id) else {
        return Mode::Fixed;
    };
    let filled = row_or_column(page, id).is_some_and(|stack| {
        if axis == usize::from(stack.direction == Direction::Vertical) {
            layer.place.grow
        } else {
            layer.place.align.unwrap_or(stack.align) == Across::Fill
        }
    });
    if filled {
        Mode::Fill
    } else if hugging(layer).is_some_and(|hug| hug[axis]) {
        Mode::Hug
    } else {
        Mode::Fixed
    }
}

impl History {
    /// Gives a side of a layer a mode, as one step. A frame that hugs the side its child is to
    /// fill keeps its size there instead. False where nothing changes.
    pub fn set_mode(
        &mut self,
        pages: &mut [Page],
        page: usize,
        id: u32,
        axis: usize,
        mode: Mode,
        measure: &mut dyn Measure,
    ) -> bool {
        let Some(shown) = pages.get(page) else {
            return false;
        };
        let Some(layer) = shown.layer(id) else {
            return false;
        };
        let mut sizing = Sizing::of(layer);
        sizing.hug[axis] = mode == Mode::Hug && layer.stack.is_some();
        if layer.text.is_some() {
            let hug = mode == Mode::Hug;
            // A width that follows the characters takes the height with it.
            sizing.text_auto = match (axis, hug) {
                (0, true) => [true, true],
                (0, false) => [false, sizing.text_auto[1]],
                (_, true) => [sizing.text_auto[0], true],
                (_, false) => [false, false],
            };
        }
        let mut holder = None;
        if let Some(stack) = row_or_column(shown, id) {
            if axis == usize::from(stack.direction == Direction::Vertical) {
                sizing.grow = mode == Mode::Fill;
            } else if mode == Mode::Fill {
                sizing.align = Some(Across::Fill);
            } else if sizing.align.unwrap_or(stack.align) == Across::Fill {
                sizing.align = Some(Across::Start);
            }
            if mode == Mode::Fill
                && stack.hug[axis]
                && let Some(parent) = shown.parent_of(id)
            {
                let mut kept = Sizing::of(parent);
                kept.hug[axis] = false;
                holder = Some((parent.id, kept));
            }
        }
        self.seal();
        let mark = self.mark();
        if let Some((parent, kept)) = holder {
            self.set(pages, page, parent, &Property::Sizing(kept), measure);
        }
        self.set(pages, page, id, &Property::Sizing(sizing), measure);
        let changed = self.mark() > mark;
        self.join(mark, false);
        self.seal();
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::Affine;

    fn layer(id: u32, at: [f64; 2], size: [f64; 2]) -> Layer {
        let mut layer = Layer::for_test(id);
        layer.transform = Affine {
            tx: at[0],
            ty: at[1],
            ..Affine::IDENTITY
        };
        layer.size = size;
        layer
    }

    #[test]
    fn a_row_keeps_its_turns_gap_and_room_and_its_shared_middle() {
        let mut frame = layer(0, [0.0, 0.0], [200.0, 60.0]);
        // The right one first in the file; middles level, heights not.
        frame.children = vec![
            layer(2, [100.0, 20.0], [40.0, 20.0]),
            layer(1, [12.0, 10.0], [70.0, 40.0]),
        ];
        let Inferred { stack, order } = inferred(&frame);
        assert_eq!(order, [1, 2]);
        assert_eq!(stack.direction, Direction::Horizontal);
        assert!((stack.gap - 18.0).abs() < 1e-9);
        assert_eq!(stack.padding, [10.0, 60.0, 10.0, 12.0]);
        assert_eq!(stack.align, Across::Center);
        assert_eq!(stack.hug, [true; 2]);
    }

    #[test]
    fn an_empty_frame_stacks_down_and_keeps_its_size() {
        let Inferred { stack, order } = inferred(&layer(0, [0.0, 0.0], [80.0, 80.0]));
        assert!(order.is_empty());
        assert_eq!(stack.direction, Direction::Vertical);
        assert_eq!(stack.hug, [false; 2]);
    }
}
