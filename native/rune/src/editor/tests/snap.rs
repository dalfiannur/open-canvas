//! Snapping a dragged layer and a dragged handle to the layers around it.

use super::{
    resize::{bounds, handle_of},
    *,
};

/// A window with two new rectangles beside the page's frame, the second one selected.
fn with_rectangles() -> (Runtime<Editor>, u32, u32) {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    let draw = |rt: &mut Runtime<Editor>, x: f32, y: f32| {
        press(rt, Key::Text("r".into()));
        click(rt, [left + x, top + y]);
        rt.state.selected().unwrap()
    };
    let still = draw(&mut rt, 40.0, 20.0);
    let dragged = draw(&mut rt, 300.0, 60.0);
    (rt, still, dragged)
}

/// The window travel that brings `from` to `to` in page units.
#[expect(clippy::cast_possible_truncation, reason = "window points")]
fn travel(rt: &Runtime<Editor>, from: f64, to: f64) -> f32 {
    ((to - from) * f64::from(rt.state.view.zoom)) as f32
}

#[test]
fn a_dragged_layer_snaps_to_an_edge_near_it_and_shows_the_line() {
    let (mut rt, still, dragged) = with_rectangles();
    let [edge, _] = position(&rt.state, still);
    let [x, y] = position(&rt.state, dragged);
    // Three window points past the other's left edge.
    let by = [travel(&rt, x, edge) + 3.0, 10.0];
    let [from_x, from_y] = middle_of(&rt, dragged);

    rt.pointer_down(from_x, from_y);
    rt.pointer_move(from_x + by[0], from_y + by[1]);
    settle(&mut rt);
    let shown = rt.state.guides().to_vec();
    assert!(
        shown
            .iter()
            .any(|guide| guide.axis == 0 && guide.at == edge),
        "{shown:?}"
    );
    rt.pointer_up(from_x + by[0], from_y + by[1]);
    settle(&mut rt);

    let [at, down] = position(&rt.state, dragged);
    assert_near([at], [edge]);
    // Nothing is near the other way, where it ends on a whole pixel.
    assert!(down > y && down.fract() == 0.0, "{down}");
    assert!(rt.state.guides().is_empty());
    undo(&mut rt);
    assert_near(position(&rt.state, dragged), [x, y]);
}

#[test]
fn the_command_key_drags_a_layer_past_an_edge() {
    let (mut rt, still, dragged) = with_rectangles();
    let [edge, _] = position(&rt.state, still);
    let [x, _] = position(&rt.state, dragged);
    let by = travel(&rt, x, edge) + 3.0;
    let from = middle_of(&rt, dragged);

    drag_freely(&mut rt, from, [by, 10.0]);
    let [at, _] = position(&rt.state, dragged);
    assert_near([at], [x + f64::from(by) / f64::from(rt.state.view.zoom)]);
}

#[test]
fn a_dragged_side_snaps_to_an_edge_near_it() {
    let (mut rt, still, dragged) = with_rectangles();
    let [edge, _] = position(&rt.state, still);
    let [x, y, width, height] = bounds(&rt.state, dragged);
    let from = handle_of(&rt, dragged, [-1, 0]);
    // The page's frame has its side at 0, just left of the rectangle's.
    let by = travel(&rt, x, edge) + 3.0;

    drag(&mut rt, from, [by, 0.0]);
    assert_near(
        bounds(&rt.state, dragged),
        [edge, y, x + width - edge, height],
    );
}
