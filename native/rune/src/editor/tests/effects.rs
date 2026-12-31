//! Adding, setting, and removing shadows and blurs in the properties panel.

use open_pencil_native_model::paint::{Effect, Rgba, Shadow};

use super::*;

/// A window with a new rectangle selected, which casts nothing.
fn with_a_rectangle() -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    press(&mut rt, Key::Text("r".into()));
    let [left, top] = canvas_corner(&rt);
    click(&mut rt, [left + 40.0, top + 40.0]);
    let id = rt.state.selected().unwrap();
    (rt, id)
}

fn effects(rt: &Runtime<Editor>, id: u32) -> Vec<Effect> {
    layer(&rt.state, id).effects.clone()
}

fn shadow(rt: &Runtime<Editor>, id: u32) -> Shadow {
    match effects(rt, id)[..] {
        [Effect::DropShadow { shadow, .. } | Effect::InnerShadow(shadow)] => shadow,
        ref other => panic!("not one shadow: {other:?}"),
    }
}

/// Undoes as a press on the layer then a shortcut would, the keys taken back from a field.
fn take_back(rt: &mut Runtime<Editor>, id: u32) {
    let at = middle_of(rt, id);
    click(rt, at);
    undo(rt);
}

fn add(rt: &mut Runtime<Editor>) {
    rt.click("Add Effect");
    settle(rt);
}

/// Scrolls the panel to its end, where the fields of an open effect are.
fn scroll_down(rt: &mut Runtime<Editor>) {
    let (x, y) = rt.find("properties").unwrap();
    rt.wheel(x, y, -2000.0);
    settle(rt);
}

#[test]
fn a_shadow_is_added_set_and_taken_back_one_step_at_a_time() {
    let (mut rt, id) = with_a_rectangle();
    add(&mut rt);
    let added = shadow(&rt, id);
    assert_eq!(added.offset, [0.0, 4.0]);
    assert_eq!(added.color, Rgba([0.0, 0.0, 0.0, 0.25]));

    // Its settings are open, ready to be changed.
    scroll_down(&mut rt);
    enter(&mut rt, "effect-x", "-6");
    enter(&mut rt, "effect-blur", "12");
    enter(&mut rt, "alpha", "60");
    let set = shadow(&rt, id);
    assert_eq!(set.offset, [-6.0, 4.0]);
    assert!((set.radius - 12.0).abs() < f32::EPSILON);
    assert!((set.color.0[3] - 0.6).abs() < 1e-6);

    // Back to the shadow as added, then to none.
    for _ in 0..3 {
        take_back(&mut rt, id);
    }
    assert_eq!(shadow(&rt, id), added);
    take_back(&mut rt, id);
    assert_eq!(effects(&rt, id), []);
}

#[test]
fn a_shadow_turns_into_a_blur_of_the_same_radius_and_is_removed() {
    let (mut rt, id) = with_a_rectangle();
    add(&mut rt);
    scroll_down(&mut rt);
    enter(&mut rt, "effect-blur", "9");

    let (left, top) = rt.find("effect-kind").unwrap();
    // The third of the four kinds.
    click(&mut rt, [left + 30.0, top]);
    assert_eq!(effects(&rt, id), [Effect::LayerBlur(9.0)]);
    assert!(rt.find("effect-x").is_none(), "a blur has no offset");

    rt.click("Remove Effect 0");
    settle(&mut rt);
    assert_eq!(effects(&rt, id), []);
    take_back(&mut rt, id);
    assert_eq!(effects(&rt, id), [Effect::LayerBlur(9.0)]);
    take_back(&mut rt, id);
    assert_eq!(shadow(&rt, id).offset, [0.0, 4.0]);
}

#[test]
fn a_paint_and_a_shadow_share_one_color_picker() {
    let (mut rt, id) = with_a_rectangle();
    add(&mut rt);

    rt.click("Fill-0");
    settle(&mut rt);
    assert!(rt.find("effect-x").is_none());
    scroll_down(&mut rt);
    enter(&mut rt, "alpha", "30");
    assert!((shadow(&rt, id).color.0[3] - 0.25).abs() < 1e-6);

    rt.click("effect-0");
    settle(&mut rt);
    scroll_down(&mut rt);
    enter(&mut rt, "alpha", "80");
    assert!((shadow(&rt, id).color.0[3] - 0.8).abs() < 1e-6);
}
