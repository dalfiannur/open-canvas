//! Rounding a rectangle's corners, all at once and one by one.

use super::*;

/// A window with two new rectangles, the first one selected.
fn with_rectangles() -> (Runtime<Editor>, u32, u32) {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    let draw = |rt: &mut Runtime<Editor>, x: f32| {
        press(rt, Key::Text("r".into()));
        click(rt, [left + x, top + 40.0]);
        rt.state.selected().unwrap()
    };
    let other = draw(&mut rt, 200.0);
    let id = draw(&mut rt, 40.0);
    (rt, id, other)
}

fn radii(rt: &Runtime<Editor>, id: u32) -> [f32; 4] {
    layer(&rt.state, id).corner_radii
}

fn choose(rt: &mut Runtime<Editor>, id: u32) {
    let at = middle_of(rt, id);
    click(rt, at);
    assert_eq!(rt.state.selected(), Some(id));
}

#[test]
fn one_corner_is_rounded_on_its_own_and_undone() {
    let (mut rt, id, _) = with_rectangles();
    enter(&mut rt, "radius", "8");
    assert_eq!(radii(&rt, id), [8.0; 4]);

    rt.click("corners");
    settle(&mut rt);
    enter(&mut rt, "BL", "20");
    assert_eq!(radii(&rt, id), [8.0, 8.0, 8.0, 20.0]);
    // Differing corners have no one radius to show.
    assert_eq!(rt.state.inspector.corners.shown_radius(), None);

    choose(&mut rt, id);
    undo(&mut rt);
    assert_eq!(radii(&rt, id), [8.0; 4]);
    assert_eq!(rt.state.inspector.corners.shown_radius(), Some(8.0));

    // The field of all four then rounds every one.
    redo(&mut rt);
    enter(&mut rt, "radius", "3");
    assert_eq!(radii(&rt, id), [3.0; 4]);
}

#[test]
fn the_corner_fields_stay_open_from_layer_to_layer() {
    let (mut rt, id, other) = with_rectangles();
    rt.click("corners");
    settle(&mut rt);
    enter(&mut rt, "TR", "12");

    choose(&mut rt, other);
    enter(&mut rt, "BR", "6");
    assert_eq!(radii(&rt, other), [0.0, 0.0, 6.0, 0.0]);
    assert_eq!(radii(&rt, id), [0.0, 12.0, 0.0, 0.0]);
}

#[test]
fn an_ellipse_has_no_corners_to_round() {
    let mut rt = opened();
    press(&mut rt, Key::Text("o".into()));
    let [left, top] = canvas_corner(&rt);
    click(&mut rt, [left + 40.0, top + 40.0]);
    assert!(rt.state.selected().is_some());
    assert!(rt.find("corners").is_none());
    assert!(rt.find("radius").is_none());
}
