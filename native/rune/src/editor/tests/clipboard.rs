//! Copying, cutting, and pasting layers with the keys.

use super::{layout::order, *};

/// The page's own frame, and two of its layers.
fn two(rt: &mut Runtime<Editor>) -> (u32, [u32; 2]) {
    let frame = &rt.state.current_page().unwrap().layers[0];
    let (board, held) = (frame.id, [frame.children[0].id, frame.children[1].id]);
    rt.state.choose(held.to_vec());
    settle(rt);
    (board, held)
}

fn top_level(rt: &Runtime<Editor>) -> Vec<u32> {
    let page = rt.state.current_page().unwrap();
    page.layers.iter().map(|layer| layer.id).collect()
}

#[test]
fn what_is_copied_is_pasted_over_the_selection_and_undone_as_one() {
    let mut rt = opened();
    let (board, held) = two(&mut rt);
    let before = order(&rt.state, board);
    let at = position(&rt.state, held[1]);

    shortcut(&mut rt, 'c', false);
    assert_eq!(rt.state.notice.as_deref(), Some("2 layers copied"));
    assert!(!rt.state.unsaved);
    shortcut(&mut rt, 'v', false);

    let made = rt.state.selection.clone();
    assert_eq!(made.len(), 2);
    assert!(made.iter().all(|id| !before.contains(id)));
    // Over the topmost of those selected, where they were.
    let after = order(&rt.state, board);
    assert_eq!(after[2..4], made[..]);
    assert_near(position(&rt.state, made[1]), at);
    assert!(rt.state.unsaved);

    undo(&mut rt);
    assert_eq!(order(&rt.state, board), before);
}

#[test]
fn what_is_cut_leaves_and_comes_back_when_pasted() {
    let mut rt = opened();
    let (board, held) = two(&mut rt);
    let before = order(&rt.state, board);
    let names: Vec<String> = held
        .iter()
        .map(|&id| layer(&rt.state, id).name.clone())
        .collect();

    shortcut(&mut rt, 'x', false);
    assert_eq!(order(&rt.state, board), before[2..]);
    shortcut(&mut rt, 'v', false);
    let made = rt.state.selection.clone();
    let pasted: Vec<String> = made
        .iter()
        .map(|&id| layer(&rt.state, id).name.clone())
        .collect();
    assert_eq!(pasted, names);
}

#[test]
fn a_selected_frame_takes_what_is_pasted_and_so_does_another_page() {
    let mut rt = opened();
    with_two_pages(&mut rt);
    let word = layer_id(&rt.state, HEADLINE);
    rt.state.choose(vec![word]);
    shortcut(&mut rt, 'c', false);

    // A frame made off the page, which does not show where the copy was.
    press(&mut rt, Key::Text("f".to_owned()));
    let at = {
        let [x, y] = canvas_corner(&rt);
        [x + 30.0, y + 30.0]
    };
    click(&mut rt, at);
    let frame = rt.state.selected().unwrap();
    shortcut(&mut rt, 'v', false);
    let inside = rt.state.selected().unwrap();
    assert_eq!(order(&rt.state, frame), [inside]);
    // In its middle.
    let into = layer(&rt.state, frame);
    let copy = layer(&rt.state, inside);
    let middle = [0, 1].map(|side| into.size[side] / 2.0);
    let [x, y] = position(&rt.state, inside);
    assert!((x + copy.size[0] / 2.0 - middle[0]).abs() <= 1.0, "{x}");
    assert!((y + copy.size[1] / 2.0 - middle[1]).abs() <= 1.0, "{y}");

    press(&mut rt, Key::PageDown);
    let count = top_level(&rt).len();
    shortcut(&mut rt, 'v', false);
    assert_eq!(top_level(&rt).len(), count + 1);
    assert_eq!(top_level(&rt).last(), rt.state.selection.first());
}

#[test]
fn a_field_keeps_the_clipboard_for_its_text() {
    let mut rt = opened();
    let word = layer_id(&rt.state, HEADLINE);
    rt.state.choose(vec![word]);
    settle(&mut rt);
    rt.click("x");
    shortcut(&mut rt, 'c', false);
    assert!(rt.state.clip.is_none());
}
