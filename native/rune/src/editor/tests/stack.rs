//! Adding auto layout with `Shift+A` or the panel, and setting it there.

use open_pencil_native_model::{document::Layer, layout::Direction};

use super::*;

/// A window with two new rectangles in a row on the page, both selected.
fn with_a_row() -> (Runtime<Editor>, u32, u32) {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    let draw = |rt: &mut Runtime<Editor>, x: f32| {
        press(rt, Key::Text("r".into()));
        click(rt, [left + x, top + 20.0]);
        rt.state.selected().unwrap()
    };
    let first = draw(&mut rt, 40.0);
    let second = draw(&mut rt, 300.0);
    rt.state.choose(vec![first, second]);
    settle(&mut rt);
    (rt, first, second)
}

fn shift_a(rt: &mut Runtime<Editor>) {
    rt.key(KeyEvent {
        key: Key::Text("A".into()),
        mods: Mods {
            shift: true,
            ..Mods::NONE
        },
    });
    settle(rt);
}

fn chosen(rt: &Runtime<Editor>) -> &Layer {
    layer(&rt.state, rt.state.selected().unwrap())
}

/// Scrolls the panel to its end, where the last of a stack's settings are.
fn scroll_down(rt: &mut Runtime<Editor>) {
    let (x, y) = rt.find("properties").unwrap();
    rt.wheel(x, y, -2000.0);
    settle(rt);
}

/// How far the second of two layers in a frame stands past the first, across and down.
fn apart(rt: &Runtime<Editor>, first: u32, second: u32) -> [f64; 2] {
    let [a, b] = [first, second].map(|id| position(&rt.state, id));
    [b[0] - a[0], b[1] - a[1]]
}

#[test]
fn shift_a_wraps_the_selection_in_a_row_which_the_panel_sets() {
    let (mut rt, first, second) = with_a_row();
    shift_a(&mut rt);
    let frame = rt.state.selected().unwrap();
    let stack = chosen(&rt).stack.clone().unwrap();
    assert_eq!(stack.direction, Direction::Horizontal);
    assert_eq!(chosen(&rt).children.len(), 2);

    enter(&mut rt, "stack-gap", "10");
    assert_near(apart(&rt, first, second), [110.0, 0.0]);
    enter(&mut rt, "stack-pad-x", "8");
    assert_near(position(&rt.state, first), [8.0, 0.0]);
    assert_near(chosen(&rt).size, [8.0 + 100.0 + 10.0 + 100.0 + 8.0, 100.0]);

    let (x, y) = rt.find("stack-direction").unwrap();
    click(&mut rt, [x + 60.0, y]);
    assert_near(apart(&rt, first, second), [0.0, 110.0]);
    assert_near(chosen(&rt).size, [116.0, 210.0]);

    // The turn of direction is a step, and so is each value typed.
    undo(&mut rt);
    assert_near(apart(&rt, first, second), [110.0, 0.0]);
    undo(&mut rt);
    undo(&mut rt);
    assert_eq!(rt.state.selected(), Some(frame));
    assert_eq!(
        chosen(&rt).stack.as_ref().map(|stack| stack.gap),
        Some(stack.gap)
    );
    // And the wrapping is one.
    undo(&mut rt);
    let page = rt.state.current_page().unwrap();
    assert!(page.layer(frame).is_none());
    assert!(page.parent_of(first).is_none() && page.parent_of(second).is_none());
}

#[test]
fn a_frame_takes_and_loses_auto_layout_from_the_panel() {
    let (mut rt, _, _) = with_a_row();
    shift_a(&mut rt);
    let frame = rt.state.selected().unwrap();

    rt.click("Remove auto layout");
    settle(&mut rt);
    assert_eq!(chosen(&rt).stack, None);
    rt.click("Add auto layout");
    settle(&mut rt);
    assert_eq!(rt.state.selected(), Some(frame));
    let added = chosen(&rt).stack.clone().unwrap();
    assert_eq!(added.direction, Direction::Horizontal);
    assert_eq!(added.hug, [true; 2]);

    scroll_down(&mut rt);
    let width = chosen(&rt).size[0];
    rt.click("hug-width");
    settle(&mut rt);
    assert_eq!(chosen(&rt).stack.as_ref().unwrap().hug, [false, true]);
    assert_near([chosen(&rt).size[0]], [width]);
}

#[test]
fn a_rectangle_takes_no_auto_layout_but_is_wrapped() {
    let (mut rt, first, _) = with_a_row();
    rt.state.choose(vec![first]);
    settle(&mut rt);
    assert!(rt.find("Add auto layout").is_none());

    shift_a(&mut rt);
    assert_eq!(chosen(&rt).children.len(), 1);
    assert!(chosen(&rt).stack.is_some());
}
