//! The constraints panel: its diagram and menus, and what the frame then does.

use open_pencil_native_model::layout::Constraint;
use rune::PhysicalInput;

use super::*;

/// A window with a new frame above the design that holds a rectangle, which is selected, with
/// its constraints open.
fn framed() -> (Runtime<Editor>, u32, u32) {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    press(&mut rt, Key::Text("f".into()));
    drag_freely(&mut rt, [left + 40.0, top + 20.0], [200.0, 80.0]);
    let frame = rt.state.selected().unwrap();
    press(&mut rt, Key::Text("r".into()));
    drag_freely(&mut rt, [left + 60.0, top + 30.0], [40.0, 20.0]);
    let shape = rt.state.selected().unwrap();
    rt.click("Constraints");
    // The section grows to take them.
    rt.frame(1.0);
    rt.frame(2.0);
    (rt, frame, shape)
}

fn held(rt: &Runtime<Editor>, id: u32) -> [Constraint; 2] {
    layer(&rt.state, id).place.constraints
}

#[test]
fn the_diagram_and_the_menus_set_what_the_frame_does_on_resize() {
    let (mut rt, frame, shape) = framed();
    assert_eq!(held(&rt, shape), [Constraint::Start; 2]);
    rt.click("Constrain right");
    settle(&mut rt);
    assert_eq!(held(&rt, shape)[0], Constraint::End);
    rt.click("constraint-1");
    settle(&mut rt);
    rt.click("Top and bottom");
    settle(&mut rt);
    assert_eq!(held(&rt, shape), [Constraint::End, Constraint::Stretch]);

    let [x, _] = position(&rt.state, shape);
    let height = layer(&rt.state, shape).size[1];
    let was = layer(&rt.state, frame).size;
    rt.state.select(Some(frame));
    rt.invalidate();
    settle(&mut rt);
    enter(&mut rt, "width", &format!("{}", was[0] + 30.0));
    enter(&mut rt, "height", &format!("{}", was[1] + 10.0));
    assert_eq!(position(&rt.state, shape)[0], x + 30.0);
    assert_eq!(layer(&rt.state, shape).size[1], height + 10.0);
}

#[test]
fn shift_holds_both_sides_and_one_undo_takes_a_press_back() {
    let (mut rt, _, shape) = framed();
    let shift = |rt: &mut Runtime<Editor>, key: &str| {
        rt.physical_input(PhysicalInput::Modifiers(Mods {
            shift: true,
            ..Mods::NONE
        }));
        rt.click(key);
        rt.physical_input(PhysicalInput::Modifiers(Mods::NONE));
        settle(rt);
    };
    shift(&mut rt, "Constrain right");
    assert_eq!(held(&rt, shape)[0], Constraint::Stretch);
    undo(&mut rt);
    assert_eq!(held(&rt, shape)[0], Constraint::Start);
}

#[test]
fn a_layer_of_the_page_says_it_takes_no_constraints() {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    press(&mut rt, Key::Text("r".into()));
    drag_freely(&mut rt, [left + 40.0, top + 20.0], [80.0, 40.0]);
    rt.click("Constraints");
    settle(&mut rt);
    assert_eq!(
        rt.state.notice.as_deref(),
        Some("Constraints apply to layers in a frame")
    );
}
