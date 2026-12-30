//! Typing text on the canvas: how it starts and ends, and what the keys do meanwhile.

use open_pencil_native_model::create::NewLayer;
use rune::WheelEvent;

use super::*;

fn characters(rt: &Runtime<Editor>, id: u32) -> String {
    layer(&rt.state, id)
        .text
        .as_ref()
        .unwrap()
        .characters
        .clone()
}

/// The headline word, looked at closely, and where its middle is in the window.
fn word(rt: &mut Runtime<Editor>) -> (u32, [f32; 2]) {
    let id = layer_id(&rt.state, HEADLINE);
    look_at(rt, id);
    rt.state.choose(vec![id]);
    settle(rt);
    (id, middle_of(rt, id))
}

fn double_click(rt: &mut Runtime<Editor>, at: [f32; 2]) {
    click(rt, at);
    click(rt, at);
}

fn type_in(rt: &mut Runtime<Editor>, what: &str) {
    for character in what.chars() {
        press(rt, Key::Text(character.to_string()));
    }
}

#[test]
fn a_double_click_types_over_the_text_and_one_undo_takes_it_back() {
    let mut rt = opened();
    let (id, at) = word(&mut rt);
    double_click(&mut rt, at);
    assert_eq!(rt.state.writing, Some(id));
    assert_eq!(rt.state.selection, [id]);
    // The field stands for the text, which is not drawn under it.
    assert!(rt.find("canvas-text").is_some());

    // All of it is selected, and letters are text, not tools.
    type_in(&mut rt, "fort");
    assert_eq!(characters(&rt, id), "fort");
    assert_eq!(rt.state.tool, None);

    press(&mut rt, Key::Escape);
    assert_eq!(rt.state.writing, None);
    assert!(rt.find("canvas-text").is_none());
    assert_eq!(rt.state.selection, [id]);
    undo(&mut rt);
    assert_eq!(characters(&rt, id), HEADLINE);
}

#[test]
fn a_click_in_the_text_puts_the_caret_there() {
    let mut rt = opened();
    let (id, at) = word(&mut rt);
    double_click(&mut rt, at);
    // Past the double click's time, so that it is a click of its own.
    rt.frame(2.0);
    click(&mut rt, at);
    type_in(&mut rt, "X");
    let typed = characters(&rt, id);
    // In the middle of the word, with all of it still there.
    assert_eq!(typed.replace('X', ""), HEADLINE);
    let at = typed.find('X').unwrap();
    assert!(at > 0 && at < HEADLINE.len(), "{typed}");
}

#[test]
fn keys_that_act_on_layers_act_on_the_text_while_it_is_written() {
    let mut rt = opened();
    let (id, at) = word(&mut rt);
    click(&mut rt, at);
    press(&mut rt, Key::Enter);
    assert_eq!(rt.state.writing, Some(id));
    type_in(&mut rt, "ab");
    press(&mut rt, Key::Backspace);
    press(&mut rt, Key::Enter);
    type_in(&mut rt, "r");
    assert_eq!(characters(&rt, id), "a\nr");
    assert!(rt.state.current_page().unwrap().layer(id).is_some());
}

#[test]
fn a_wheel_over_the_field_still_moves_the_canvas() {
    let mut rt = opened();
    let (id, at) = word(&mut rt);
    double_click(&mut rt, at);
    let pan = rt.state.view.pan;
    let mut wheel = WheelEvent::default();
    (wheel.x, wheel.y) = (at[0], at[1]);
    wheel.dy = 30.0;
    rt.wheel_event(wheel);
    settle(&mut rt);
    assert_ne!(rt.state.view.pan[1].to_bits(), pan[1].to_bits());
    // The field moved with the text and is still typed into.
    type_in(&mut rt, "ok");
    assert_eq!(characters(&rt, id), "ok");
}

#[test]
fn a_press_off_the_text_leaves_it_as_typed() {
    let mut rt = opened();
    let (id, at) = word(&mut rt);
    double_click(&mut rt, at);
    type_in(&mut rt, "gratis");
    let corner = canvas_corner(&rt);
    click(&mut rt, [corner[0] + 5.0, corner[1] + 5.0]);
    assert_eq!(rt.state.writing, None);
    assert_eq!(characters(&rt, id), "gratis");
    assert_ne!(rt.state.selection, [id]);
    // The canvas has the keys again.
    press(&mut rt, Key::Text("r".to_owned()));
    assert_eq!(rt.state.tool, Some(NewLayer::Rectangle));
    assert_eq!(characters(&rt, id), "gratis");
}

#[test]
fn a_text_left_empty_is_taken_out() {
    let mut rt = opened();
    let (id, at) = word(&mut rt);
    double_click(&mut rt, at);
    press(&mut rt, Key::Backspace);
    assert_eq!(characters(&rt, id), "");
    press(&mut rt, Key::Escape);
    assert!(rt.state.current_page().unwrap().layer(id).is_none());
    assert!(rt.state.selection.is_empty());
    undo(&mut rt);
    assert!(rt.state.current_page().unwrap().layer(id).is_some());
}

#[test]
fn what_the_properties_type_shows_in_the_field_too() {
    let mut rt = opened();
    let (id, at) = word(&mut rt);
    double_click(&mut rt, at);
    rt.state.edit_characters("from the panel");
    settle(&mut rt);
    assert_eq!(characters(&rt, id), "from the panel");
    assert_eq!(rt.state.written.text, "from the panel");
    assert_eq!(rt.state.writing, Some(id));
}
