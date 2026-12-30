//! Grouping and ungrouping with the keys.

use super::{layout::order, *};

/// The frame's two layers at the bottom of the page.
fn two(rt: &mut Runtime<Editor>) -> (u32, [u32; 2]) {
    let frame = &rt.state.current_page().unwrap().layers[0];
    let (board, held) = (frame.id, [frame.children[0].id, frame.children[1].id]);
    rt.state.choose(held.to_vec());
    settle(rt);
    (board, held)
}

#[test]
fn ctrl_g_groups_the_selection_and_shift_takes_it_apart() {
    let mut rt = opened();
    let (board, held) = two(&mut rt);
    let before = order(&rt.state, board);

    shortcut(&mut rt, 'g', false);
    let group = rt.state.selected().unwrap();
    assert_eq!(order(&rt.state, group), held);
    assert_eq!(order(&rt.state, board)[0], group);
    assert!(rt.state.tree.is_selected(&group.to_string()));
    assert!(rt.state.unsaved);

    shortcut(&mut rt, 'g', true);
    assert_eq!(order(&rt.state, board), before);
    assert_eq!(rt.state.selection, held);

    // One undo for each, with what it acted on selected.
    undo(&mut rt);
    assert_eq!(rt.state.selection, [group]);
    undo(&mut rt);
    assert_eq!(order(&rt.state, board), before);
    assert_eq!(rt.state.selection, held);
    redo(&mut rt);
    assert_eq!(rt.state.selection, [group]);
}

#[test]
fn several_groups_are_ungrouped_as_one_step() {
    let mut rt = opened();
    let (board, [first, second]) = two(&mut rt);
    rt.state.choose(vec![first]);
    shortcut(&mut rt, 'g', false);
    let one = rt.state.selected().unwrap();
    rt.state.choose(vec![second]);
    shortcut(&mut rt, 'g', false);
    let other = rt.state.selected().unwrap();
    let grouped = order(&rt.state, board);

    rt.state.choose(vec![one, other]);
    shortcut(&mut rt, 'g', true);
    assert_eq!(rt.state.selection, [first, second]);
    undo(&mut rt);
    assert_eq!(order(&rt.state, board), grouped);
    assert_eq!(rt.state.selection, [one, other]);
}

#[test]
fn what_holds_no_layers_says_so() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    rt.state.choose(vec![id]);
    shortcut(&mut rt, 'g', true);
    assert!(rt.state.notice.as_deref().unwrap().contains("ungrouped"));
    assert_eq!(rt.state.selection, [id]);
    assert!(!rt.state.unsaved);

    rt.state.choose(Vec::new());
    shortcut(&mut rt, 'g', false);
    assert!(!rt.state.unsaved);
}
