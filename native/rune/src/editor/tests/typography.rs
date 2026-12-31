//! Setting a text's font, alignment, and spacing in the panel.

use open_pencil_native_model::text::{Align, LineHeight, Spacing, Text, VerticalAlign};

use super::*;

/// A window with a new text of a fixed box selected, its panel scrolled to its end.
fn with_a_text() -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    press(&mut rt, Key::Text("t".into()));
    let [left, top] = canvas_corner(&rt);
    drag_freely(&mut rt, [left + 40.0, top + 20.0], [300.0, 100.0]);
    // Out of typing on the canvas, with the text still selected.
    press(&mut rt, Key::Escape);
    let id = rt.state.selected().unwrap();
    scroll_down(&mut rt);
    (rt, id)
}

fn scroll_down(rt: &mut Runtime<Editor>) {
    let (x, y) = rt.find("properties").unwrap();
    rt.wheel(x, y, -3000.0);
    settle(rt);
}

fn text(rt: &Runtime<Editor>, id: u32) -> Text {
    layer(&rt.state, id).text.clone().unwrap()
}

/// Opens a picker, searches it, and takes the first it finds.
fn choose_in(rt: &mut Runtime<Editor>, key: &str, search: &str) {
    rt.click(&format!("{key}-trigger"));
    settle(rt);
    press(rt, Key::Text(search.into()));
    press(rt, Key::Enter);
}

fn pick(rt: &mut Runtime<Editor>, key: &str, across: f32) {
    let (x, y) = rt.find(key).unwrap();
    click(rt, [x + across, y]);
}

#[test]
fn a_style_is_chosen_from_the_picker_and_undone() {
    let (mut rt, id) = with_a_text();
    let held = text(&rt, id);
    assert_eq!(
        (held.font.family.as_str(), held.font.italic),
        ("Inter", false)
    );

    choose_in(&mut rt, "text-style", "semi bold italic");
    let font = text(&rt, id).font;
    assert!(
        (font.weight - 600.0).abs() < f32::EPSILON && font.italic,
        "{font:?}"
    );
    // The letters typed searched the list, and picked no tool.
    assert!(rt.state.tool.is_none());

    let at = middle_of(&rt, id);
    click(&mut rt, at);
    undo(&mut rt);
    assert_eq!(text(&rt, id).font, held.font);
}

#[test]
fn a_family_is_found_by_typing_its_name() {
    let (mut rt, id) = with_a_text();
    // A family the document names is offered, whether or not this machine has it.
    let headline = layer_id(&rt.state, HEADLINE);
    let document = rt.state.document.as_mut().unwrap();
    let named = document.pages[0].find_mut(headline).unwrap();
    named.text.as_mut().unwrap().font.family = "Probe Sans".into();
    choose_in(&mut rt, "text-style", "bold");
    let weight = text(&rt, id).font.weight;
    scroll_down(&mut rt);
    choose_in(&mut rt, "text-family", "probe");
    let font = text(&rt, id).font;
    // The weight stays with another family.
    assert_eq!(font.family, "Probe Sans");
    assert!((font.weight - weight).abs() < f32::EPSILON);
}

#[test]
fn alignment_line_height_and_spacing_are_set() {
    let (mut rt, id) = with_a_text();
    // The last of the three, along and then down.
    pick(&mut rt, "text-align", 30.0);
    pick(&mut rt, "text-vertical", 30.0);
    let set = text(&rt, id);
    assert_eq!(set.align, Align::Right);
    assert_eq!(set.vertical_align, VerticalAlign::Bottom);

    enter(&mut rt, "line-height", "30");
    assert_eq!(text(&rt, id).line_height, Some(LineHeight::Pixels(30.0)));
    enter(&mut rt, "letter-spacing", "2");
    // A new text states its spacing in percent, as Figma's does, and keeps to it.
    assert_eq!(text(&rt, id).letter_spacing, Spacing::Percent(2.0));

    rt.click("line-height");
    shortcut(&mut rt, 'a', false);
    press(&mut rt, Key::Backspace);
    press(&mut rt, Key::Enter);
    assert_eq!(
        text(&rt, id).line_height,
        Some(LineHeight::OfFont(100.0)),
        "back to the font's own"
    );
}
