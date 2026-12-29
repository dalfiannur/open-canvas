use super::*;
use crate::{document::Shape, history::History};

/// A box of `size` at `at` in its parent.
fn layer(id: u32, at: [f64; 2], size: [f64; 2]) -> Layer {
    let mut layer = Layer::for_test(id);
    [layer.transform.tx, layer.transform.ty] = at;
    layer.size = size;
    layer
}

fn stack(direction: Direction) -> Stack {
    Stack {
        direction,
        wrap: false,
        gap: 0.0,
        line_gap: 0.0,
        padding: [0.0; 4],
        justify: Justify::Start,
        align: Across::Start,
        spread_lines: false,
        hug: [false; 2],
        strokes: None,
        counts_strokes: false,
    }
}

/// A frame of id 1 holding `children`, on a page of its own.
fn framed(size: [f64; 2], stack: Option<Stack>, children: Vec<Layer>) -> [Page; 1] {
    let mut frame = layer(1, [0.0, 0.0], size);
    frame.stack = stack.map(Box::new);
    frame.children = children;
    [Page::for_test(vec![frame])]
}

fn edit(history: &mut History, pages: &mut [Page], id: u32, property: &Property) {
    assert!(history.set(pages, 0, id, property, &mut Unmeasured));
    history.seal();
}

/// Each layer's place and size: the frame's, then its children's.
fn boxes(pages: &[Page]) -> Vec<[f64; 4]> {
    let frame = &pages[0].layers[0];
    std::iter::once(frame)
        .chain(&frame.children)
        .map(|layer| {
            [
                layer.transform.tx,
                layer.transform.ty,
                layer.size[0],
                layer.size[1],
            ]
        })
        .collect()
}

/// Children of these sizes, from id 2, all at the frame's corner.
fn children(sizes: &[[f64; 2]]) -> Vec<Layer> {
    (2..)
        .zip(sizes)
        .map(|(id, &size)| layer(id, [0.0, 0.0], size))
        .collect()
}

#[test]
fn a_hugging_row_closes_up_around_a_hidden_child_and_undo_puts_it_back() {
    let mut row = stack(Direction::Horizontal);
    row.padding = [10.0, 20.0, 30.0, 40.0];
    row.gap = 5.0;
    row.hug = [true; 2];
    let mut pages = framed(
        [200.0, 70.0],
        Some(row),
        children(&[[30.0, 10.0], [40.0, 20.0], [50.0, 30.0]]),
    );
    let untouched = boxes(&pages);
    let mut history = History::default();

    edit(&mut history, &mut pages, 3, &Property::Visible(false));
    let [frame, first, _, third] = boxes(&pages)[..] else {
        unreachable!()
    };
    assert_eq!(frame, [0.0, 0.0, 145.0, 70.0]);
    assert_eq!(first, [40.0, 10.0, 30.0, 10.0]);
    assert_eq!(third, [75.0, 10.0, 50.0, 30.0]);

    history.undo(&mut pages);
    assert_eq!(boxes(&pages), untouched);
}

#[test]
fn filling_children_share_the_room_and_stop_at_their_limits() {
    let mut children = children(&[[100.0, 10.0]; 3]);
    for child in &mut children {
        child.place.grow = true;
    }
    children[0].place.max[0] = Some(50.0);
    let mut pages = framed([300.0, 10.0], Some(stack(Direction::Horizontal)), children);

    let mut history = History::default();
    edit(&mut history, &mut pages, 1, &Property::Size([360.0, 10.0]));
    let widths: Vec<f64> = boxes(&pages)[1..].iter().map(|b| b[2]).collect();
    assert_eq!(widths, [50.0, 155.0, 155.0]);
}

#[test]
fn a_column_stretches_what_fills_it_and_hugs_the_heights() {
    let mut column = stack(Direction::Vertical);
    column.padding = [4.0; 4];
    column.align = Across::Fill;
    column.hug = [false, true];
    let mut pages = framed(
        [100.0, 38.0],
        Some(column),
        children(&[[92.0, 10.0], [92.0, 20.0]]),
    );

    let mut history = History::default();
    edit(&mut history, &mut pages, 1, &Property::Size([60.0, 38.0]));
    assert_eq!(
        boxes(&pages),
        [
            [0.0, 0.0, 60.0, 38.0],
            [4.0, 4.0, 52.0, 10.0],
            [4.0, 14.0, 52.0, 20.0],
        ]
    );
}

#[test]
fn spread_children_overlap_when_they_overflow() {
    let mut row = stack(Direction::Horizontal);
    row.justify = Justify::Between;
    let mut pages = framed([200.0, 10.0], Some(row), children(&[[80.0, 10.0]; 2]));

    let mut history = History::default();
    edit(&mut history, &mut pages, 1, &Property::Size([100.0, 10.0]));
    let lefts: Vec<f64> = boxes(&pages)[1..].iter().map(|b| b[0]).collect();
    assert_eq!(lefts, [0.0, 20.0]);
}

#[test]
fn one_evenly_spread_child_stands_in_the_middle() {
    let mut row = stack(Direction::Horizontal);
    row.justify = Justify::Evenly;
    let mut pages = framed([200.0, 10.0], Some(row), children(&[[20.0, 10.0]]));

    let mut history = History::default();
    edit(&mut history, &mut pages, 1, &Property::Size([100.0, 10.0]));
    assert_eq!(boxes(&pages)[1], [40.0, 0.0, 20.0, 10.0]);
}

#[test]
fn a_wrapping_row_breaks_where_a_child_no_longer_fits() {
    let mut row = stack(Direction::Horizontal);
    row.wrap = true;
    row.gap = 10.0;
    row.line_gap = 5.0;
    row.hug = [false, true];
    let mut pages = framed([200.0, 10.0], Some(row), children(&[[40.0, 10.0]; 3]));

    let mut history = History::default();
    edit(&mut history, &mut pages, 1, &Property::Size([100.0, 10.0]));
    assert_eq!(
        boxes(&pages),
        [
            [0.0, 0.0, 100.0, 25.0],
            [0.0, 0.0, 40.0, 10.0],
            [50.0, 0.0, 40.0, 10.0],
            [0.0, 15.0, 40.0, 10.0],
        ]
    );
}

#[test]
fn constraints_keep_a_child_outside_the_flow_by_its_edge() {
    let mut children = children(&[[20.0, 10.0]; 2]);
    children[1].place.absolute = true;
    children[1].place.constraints = [Constraint::End, Constraint::Start];
    children[1].transform.tx = 70.0;
    let mut pages = framed([100.0, 10.0], Some(stack(Direction::Horizontal)), children);

    let mut history = History::default();
    edit(&mut history, &mut pages, 1, &Property::Size([150.0, 10.0]));
    assert_eq!(boxes(&pages)[2], [120.0, 0.0, 20.0, 10.0]);
}

#[test]
fn a_group_follows_its_children_which_stay_on_the_page() {
    let mut pages = framed([20.0, 10.0], None, children(&[[10.0, 10.0]; 2]));
    pages[0].layers[0].fits_children = true;
    pages[0].layers[0].transform.tx = 100.0;
    pages[0].layers[0].children[1].transform.tx = 10.0;
    let untouched = boxes(&pages);

    let mut history = History::default();
    edit(
        &mut history,
        &mut pages,
        3,
        &Property::Position([-5.0, 0.0]),
    );
    assert_eq!(
        boxes(&pages),
        [
            [95.0, 0.0, 15.0, 10.0],
            [5.0, 0.0, 10.0, 10.0],
            [0.0, 0.0, 10.0, 10.0],
        ]
    );

    history.undo(&mut pages);
    assert_eq!(boxes(&pages), untouched);
}

#[test]
fn a_size_set_by_hand_stops_a_frame_hugging_until_undone() {
    let mut row = stack(Direction::Horizontal);
    row.hug = [true; 2];
    let mut pages = framed([20.0, 10.0], Some(row), children(&[[20.0, 10.0]]));

    let mut history = History::default();
    edit(&mut history, &mut pages, 1, &Property::Size([50.0, 10.0]));
    assert_eq!(boxes(&pages)[0], [0.0, 0.0, 50.0, 10.0]);
    let hug = |pages: &[Page]| pages[0].layers[0].stack.as_ref().unwrap().hug;
    assert_eq!(hug(&pages), [false, true]);

    history.undo(&mut pages);
    assert_eq!(hug(&pages), [true, true]);
    assert_eq!(boxes(&pages)[0], [0.0, 0.0, 20.0, 10.0]);
}

#[test]
fn a_dragged_child_drops_after_the_siblings_whose_middle_the_pointer_passed() {
    let mut children = children(&[[20.0, 10.0]; 3]);
    for (at, child) in (0..).zip(&mut children) {
        child.transform.tx = f64::from(at) * 30.0;
    }
    let pages = framed([80.0, 10.0], Some(stack(Direction::Horizontal)), children);

    assert_eq!(drop_index(&pages[0], 2, [5.0, 5.0]), Some(0));
    assert_eq!(drop_index(&pages[0], 2, [45.0, 5.0]), Some(1));
    assert_eq!(drop_index(&pages[0], 2, [75.0, 5.0]), Some(2));
    // Nothing places a layer of a frame that stacks nothing.
    let mut loose = framed([80.0, 10.0], None, Vec::new());
    loose[0].layers[0].children = vec![layer(2, [0.0, 0.0], [20.0, 10.0])];
    loose[0].layers[0].children[0].shape = Shape::Rectangle;
    assert_eq!(drop_index(&loose[0], 2, [5.0, 5.0]), None);
}
