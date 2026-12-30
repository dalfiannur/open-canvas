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
        columns: Vec::new(),
        rows: Vec::new(),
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
fn a_group_given_a_size_scales_what_it_holds() {
    let mut pages = framed([20.0, 10.0], None, children(&[[10.0, 10.0]; 2]));
    pages[0].layers[0].fits_children = true;
    pages[0].layers[0].children[1].transform.tx = 10.0;
    let untouched = boxes(&pages);

    let mut history = History::default();
    edit(&mut history, &mut pages, 1, &Property::Size([40.0, 30.0]));
    assert_eq!(
        boxes(&pages),
        [
            [0.0, 0.0, 40.0, 30.0],
            [0.0, 0.0, 20.0, 30.0],
            [20.0, 0.0, 20.0, 30.0],
        ]
    );

    history.undo(&mut pages);
    assert_eq!(boxes(&pages), untouched);
}

#[test]
fn a_dragged_handle_lays_out_from_where_it_began_and_is_one_step() {
    let mut pages = framed([100.0, 50.0], None, children(&[[40.0, 20.0]]));
    pages[0].layers[0].children[0].place.constraints[0] = Constraint::Stretch;
    let untouched = boxes(&pages);

    let mut history = History::default();
    let mut pull = |pages: &mut [Page], x: f64| {
        let bounds = Property::Bounds {
            position: [x, 0.0],
            size: [100.0 - x, 50.0],
        };
        history.set(pages, 0, 1, &bounds, &mut Unmeasured);
    };
    // Past the child's width, which it cannot go below, and back.
    pull(&mut pages, 90.0);
    assert_eq!(boxes(&pages)[1], [0.0, 0.0, 0.0, 20.0]);
    pull(&mut pages, 10.0);
    assert_eq!(boxes(&pages)[0], [10.0, 0.0, 90.0, 50.0]);
    assert_eq!(boxes(&pages)[1], [0.0, 0.0, 30.0, 20.0]);

    history.undo(&mut pages);
    assert_eq!(boxes(&pages), untouched);
    assert_eq!(history.undo(&mut pages), None);
    history.redo(&mut pages);
    assert_eq!(boxes(&pages)[1], [0.0, 0.0, 30.0, 20.0]);
}

#[test]
fn a_second_drag_of_a_handle_is_a_step_of_its_own() {
    let mut pages = framed([100.0, 50.0], None, Vec::new());
    let mut history = History::default();
    let pull = |history: &mut History, pages: &mut [Page], width: f64| {
        let bounds = Property::Bounds {
            position: [0.0, 0.0],
            size: [width, 50.0],
        };
        history.set(pages, 0, 1, &bounds, &mut Unmeasured);
    };
    for widths in [[110.0, 120.0], [130.0, 140.0]] {
        history.seal();
        for width in widths {
            pull(&mut history, &mut pages, width);
        }
    }

    history.undo(&mut pages);
    assert_eq!(boxes(&pages)[0], [0.0, 0.0, 120.0, 50.0]);
    history.undo(&mut pages);
    assert_eq!(boxes(&pages)[0], [0.0, 0.0, 100.0, 50.0]);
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

/// Tracks of these sizes, with ids from `first`.
fn tracks(first: u64, sizes: &[TrackSize]) -> Vec<Track> {
    (first..)
        .zip(sizes)
        .map(|(id, &size)| Track { id, size })
        .collect()
}

/// A grid of `columns` and `rows`, whose ids start at 10 and 20, 10 apart across and 5 down.
fn grid(columns: &[TrackSize], rows: &[TrackSize]) -> Stack {
    let mut grid = stack(Direction::Grid);
    grid.columns = tracks(10, columns);
    grid.rows = tracks(20, rows);
    grid.gap = 10.0;
    grid.line_gap = 5.0;
    grid
}

/// A child of `size` in the cell of this column and row, spanning `span` of them.
fn celled(id: u32, size: [f64; 2], [column, row]: [u64; 2], span: [usize; 2]) -> Layer {
    let mut child = layer(id, [0.0, 0.0], size);
    child.place.cell = Some(Cell {
        row: 20 + row,
        column: 10 + column,
        span,
    });
    child
}

#[test]
fn flexible_cells_share_the_room_and_hold_children_where_each_stands() {
    let mut filling = celled(2, [1.0, 1.0], [0, 0], [1, 1]);
    filling.place.grow = true;
    filling.place.align = Some(Across::Fill);
    let mut middle = celled(3, [20.0, 30.0], [1, 0], [1, 1]);
    middle.place.cell_align = [Across::Center, Across::Center];
    let mut last = celled(4, [20.0, 10.0], [0, 1], [2, 1]);
    last.place.cell_align = [Across::End, Across::Start];
    let mut pages = framed(
        [110.0, 45.0],
        Some(grid(&[TrackSize::Flex(1.0); 2], &[TrackSize::Flex(1.0); 2])),
        vec![filling, middle, last],
    );

    let mut history = History::default();
    // Cells of 100 by 20, with 10 and 5 between them.
    edit(&mut history, &mut pages, 1, &Property::Size([210.0, 45.0]));
    assert_eq!(
        boxes(&pages)[1..],
        [
            [0.0, 0.0, 100.0, 20.0],
            // Taller than its row, it reaches past it above and below alike.
            [150.0, -5.0, 20.0, 30.0],
            [190.0, 25.0, 20.0, 10.0],
        ]
    );
}

#[test]
fn a_hugging_grid_follows_its_fixed_and_hugging_tracks() {
    let mut stack = grid(&[TrackSize::Fixed(30.0), TrackSize::Hug], &[TrackSize::Hug]);
    stack.hug = [true; 2];
    let mut pages = framed(
        [0.0, 0.0],
        Some(stack),
        vec![
            celled(2, [50.0, 12.0], [0, 0], [1, 1]),
            celled(3, [20.0, 8.0], [1, 0], [1, 1]),
        ],
    );

    let mut history = History::default();
    edit(&mut history, &mut pages, 3, &Property::Size([60.0, 8.0]));
    assert_eq!(boxes(&pages)[0], [0.0, 0.0, 100.0, 12.0]);
    assert_eq!(boxes(&pages)[2], [40.0, 0.0, 60.0, 8.0]);
}

#[test]
fn a_child_drops_on_an_empty_cell_or_trades_with_one_of_its_size() {
    let pages = framed(
        [210.0, 45.0],
        Some(grid(&[TrackSize::Flex(1.0); 2], &[TrackSize::Flex(1.0); 2])),
        vec![
            celled(2, [100.0, 20.0], [0, 0], [1, 1]),
            celled(3, [100.0, 20.0], [1, 0], [1, 1]),
            celled(4, [210.0, 20.0], [0, 1], [2, 1]),
        ],
    );

    assert_eq!(drop_cell(&pages[0], 2, [50.0, 10.0]), None);
    assert_eq!(drop_cell(&pages[0], 2, [150.0, 10.0]), Some([20, 11]));
    // The second row is held by a child twice as wide.
    assert_eq!(drop_cell(&pages[0], 2, [50.0, 35.0]), None);
    // Which starts no later than lets both its columns be.
    assert_eq!(drop_cell(&pages[0], 4, [150.0, 10.0]), None);

    // By a step: onto the neighbor to trade, and nowhere past the edge or into the wide one.
    assert_eq!(step_cell(&pages[0], 2, [1, 0]), Some([20, 11]));
    assert_eq!(step_cell(&pages[0], 2, [-1, 0]), None);
    assert_eq!(step_cell(&pages[0], 2, [0, 1]), None);
    assert_eq!(step_cell(&pages[0], 4, [1, 0]), None);
}

#[test]
fn a_step_in_a_stack_passes_the_next_layer_the_flow_places() {
    let mut floating = layer(3, [0.0, 0.0], [10.0, 10.0]);
    floating.place.absolute = true;
    let mut held = children(&[[10.0, 10.0], [10.0, 10.0], [10.0, 10.0]]);
    held[1] = floating;
    let pages = framed([100.0, 10.0], Some(stack(Direction::Horizontal)), held);

    assert_eq!(step_index(&pages[0], 2, true), Some(2));
    assert_eq!(step_index(&pages[0], 4, false), Some(0));
    assert_eq!(step_index(&pages[0], 2, false), None);
    assert_eq!(step_index(&pages[0], 4, true), None);
    // The one out of the flow has no turn to take.
    assert_eq!(step_index(&pages[0], 3, true), None);
}

#[test]
fn a_drag_across_cells_trades_only_with_the_one_it_ends_on() {
    let row = |id, column| celled(id, [100.0, 20.0], [column, 0], [1, 1]);
    let mut pages = framed(
        [320.0, 20.0],
        Some(grid(&[TrackSize::Flex(1.0); 3], &[TrackSize::Flex(1.0)])),
        vec![row(2, 0), row(3, 1), row(4, 2)],
    );
    let columns = |pages: &[Page]| -> Vec<u64> {
        let children = &pages[0].layers[0].children;
        children
            .iter()
            .map(|child| child.place.cell.unwrap().column)
            .collect()
    };

    let mut history = History::default();
    let mut drag = |pages: &mut [Page], column| {
        history.set(pages, 0, 2, &Property::Cell([20, column]), &mut Unmeasured)
    };
    assert!(drag(&mut pages, 11));
    assert!(drag(&mut pages, 12));
    assert_eq!(columns(&pages), [12, 11, 10]);
    assert!(!drag(&mut pages, 12));
    // Back where it began, everything is as it was, and there is nothing to undo.
    assert!(drag(&mut pages, 10));
    assert_eq!(columns(&pages), [10, 11, 12]);
    assert_eq!(history.undo(&mut pages), None);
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
