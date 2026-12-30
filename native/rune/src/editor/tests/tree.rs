//! Moving layers by dragging their rows in the tree.

use open_pencil_native_model::document::Page;
use rune::PhysicalInput;

use super::{layout::order, *};

/// Where on a row a drag lets go, as a share of the row's height.
const UPPER: f32 = 0.1;
const MIDDLE: f32 = 0.5;

/// The point of the tree row of `id` that is `share` down it.
fn row(rt: &Runtime<Editor>, id: u32, share: f32) -> [f32; 2] {
    let elements = rt.elements();
    let top = elements
        .iter()
        .find(|element| element.key.as_deref() == Some("layers"))
        .unwrap()
        .rect[1];
    // The pages' rows are keyed by position, above the tree.
    let [x, y, _, height] = elements
        .iter()
        .find(|element| element.key.as_deref() == Some(&id.to_string()) && element.rect[1] >= top)
        .unwrap()
        .rect;
    [x + 100.0, y + height * share]
}

fn drag_row(rt: &mut Runtime<Editor>, from: u32, onto: u32, share: f32) {
    let [x, y] = row(rt, from, MIDDLE);
    let [to_x, to_y] = row(rt, onto, share);
    rt.pointer_down(x, y);
    rt.pointer_move(x, y + 8.0);
    settle(rt);
    rt.pointer_move(to_x, to_y);
    settle(rt);
    rt.pointer_up(to_x, to_y);
    settle(rt);
}

fn page(rt: &Runtime<Editor>) -> &Page {
    rt.state.current_page().unwrap()
}

fn parent(rt: &Runtime<Editor>, id: u32) -> Option<u32> {
    page(rt).parent_of(id).map(|parent| parent.id)
}

fn on_page(rt: &Runtime<Editor>, id: u32) -> [f64; 2] {
    let (_, world) = page(rt).with_world(id).unwrap();
    [world.tx, world.ty]
}

/// The page's own frame, opened in the tree.
fn board(rt: &mut Runtime<Editor>) -> u32 {
    let id = page(rt).layers[0].id;
    rt.state.tree.set_expanded(&id.to_string(), true);
    settle(rt);
    // The rows it opens spring into place.
    rt.settle_all();
    settle(rt);
    id
}

/// A child of the frame that is a frame of its own, and the group beside it, which holds its
/// layers where they are.
fn frame_and_group(rt: &Runtime<Editor>) -> [u32; 2] {
    let board = &page(rt).layers[0];
    let find = |wanted: fn(&Layer) -> bool| board.children.iter().find(|layer| wanted(layer));
    let frame = find(|layer| layer.kind == "Frame" && !layer.fits_children).unwrap();
    let group = find(|layer| layer.fits_children).unwrap();
    [frame.id, group.id]
}

#[test]
fn a_row_dropped_on_a_frame_goes_into_it_where_it_stands_on_the_page() {
    let mut rt = opened();
    let board = board(&mut rt);
    let [moved, into] = frame_and_group(&rt);
    let before = order(&rt.state, board);
    let at = on_page(&rt, moved);

    drag_row(&mut rt, moved, into, MIDDLE);
    assert_eq!(parent(&rt, moved), Some(into));
    assert_eq!(order(&rt.state, into).last(), Some(&moved));
    assert_near(on_page(&rt, moved), at);
    assert_eq!(rt.state.selection, [moved]);
    // The tree opens to where it went, and no drop is marked any more.
    assert!(rt.state.tree.is_expanded(&into.to_string()));
    assert!(rt.state.dropping.is_none());
    assert!(rt.state.unsaved);

    undo(&mut rt);
    assert_eq!(order(&rt.state, board), before);
    redo(&mut rt);
    assert_eq!(parent(&rt, moved), Some(into));
}

#[test]
fn a_row_dropped_above_another_takes_its_turn_over_it() {
    let mut rt = opened();
    let board = board(&mut rt);
    let before = order(&rt.state, board);
    // The bottom of the tree to above its top row.
    let (bottom, top) = (before[0], *before.last().unwrap());

    drag_row(&mut rt, bottom, top, UPPER);
    let mut expected = before[1..].to_vec();
    expected.push(bottom);
    assert_eq!(order(&rt.state, board), expected);
    assert_eq!(parent(&rt, bottom), Some(board));
}

#[test]
fn the_selected_rows_move_together_in_their_order() {
    let mut rt = opened();
    let board = board(&mut rt);
    let [first, into] = frame_and_group(&rt);
    let children = order(&rt.state, board);
    let second = *children
        .iter()
        .find(|&&id| id != first && id != into && layer(&rt.state, id).kind != "Instance")
        .unwrap();

    let at = row(&rt, first, MIDDLE);
    click(&mut rt, at);
    rt.physical_input(PhysicalInput::Modifiers(Mods {
        cmd: true,
        ctrl: true,
        ..Mods::NONE
    }));
    let at = row(&rt, second, MIDDLE);
    click(&mut rt, at);
    rt.physical_input(PhysicalInput::Modifiers(Mods::NONE));
    assert_eq!(rt.state.selection.len(), 2);

    drag_row(&mut rt, first, into, MIDDLE);
    assert_eq!(parent(&rt, first), Some(into));
    assert_eq!(parent(&rt, second), Some(into));
    let held = order(&rt.state, into);
    let turn = |id: u32| children.iter().position(|&child| child == id).unwrap();
    let expected = if turn(first) < turn(second) {
        [first, second]
    } else {
        [second, first]
    };
    assert_eq!(held[held.len() - 2..], expected);
    // One step.
    undo(&mut rt);
    assert_eq!(order(&rt.state, board), children);
}

#[test]
fn a_drop_that_cannot_be_says_why_or_does_nothing() {
    let mut rt = opened();
    let board = board(&mut rt);
    let [holder, _] = frame_and_group(&rt);
    let before = order(&rt.state, board);

    // Onto what it holds.
    drag_row(&mut rt, board, holder, MIDDLE);
    assert_eq!(order(&rt.state, board), before);
    assert!(rt.state.notice.is_none());
    assert!(!rt.state.unsaved);

    let instance = *before
        .iter()
        .find(|&&id| layer(&rt.state, id).kind == "Instance")
        .unwrap();
    drag_row(&mut rt, holder, instance, MIDDLE);
    // An instance holds no drop: its row is a place among its siblings.
    assert_eq!(parent(&rt, holder), Some(board));
}
