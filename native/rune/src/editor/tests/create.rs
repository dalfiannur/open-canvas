//! Making layers with the tools: drawn or clicked, where they go, and undoing them.

use open_pencil_native_model::{
    layout::{Direction, flow_of},
    view::frame_at,
};
use rune::PhysicalInput;

use super::{layout::order, *};

/// The window point over a page point.
#[expect(clippy::cast_possible_truncation, reason = "window points")]
fn over(rt: &Runtime<Editor>, [x, y]: [f64; 2]) -> [f32; 2] {
    let (x, y) = rt.state.view.transform(canvas_corner(rt)).apply(x, y);
    [x as f32, y as f32]
}

fn tool(rt: &mut Runtime<Editor>, key: &str) {
    press(rt, Key::Text(key.to_owned()));
}

/// The page's own frame and where its top left corner is.
fn frame(rt: &Runtime<Editor>) -> (u32, [f64; 2]) {
    let frame = &rt.state.current_page().unwrap().layers[0];
    (frame.id, [frame.transform.tx, frame.transform.ty])
}

/// A page point `[dx, dy]` from the frame's corner, rounded to the frame's own units.
fn within(rt: &Runtime<Editor>, [dx, dy]: [f64; 2]) -> [f64; 2] {
    let (_, [x, y]) = frame(rt);
    [x + dx, y + dy]
}

/// Draws from one page point to another.
fn draw(rt: &mut Runtime<Editor>, from: [f64; 2], to: [f64; 2]) {
    let from = over(rt, from);
    let to = over(rt, to);
    drag(rt, from, [to[0] - from[0], to[1] - from[1]]);
}

fn made(rt: &Runtime<Editor>) -> &Layer {
    layer(&rt.state, rt.state.selected().unwrap())
}

/// The number a new layer's name ends in.
fn number(name: &str, kind: &str) -> u32 {
    name.strip_prefix(kind).unwrap().trim().parse().unwrap()
}

fn assert_whole_near(actual: [f64; 2], expected: [f64; 2]) {
    // Window points are f32, and a new layer stands on whole units.
    for (actual, expected) in actual.into_iter().zip(expected) {
        assert!((actual - expected).abs() <= 1.0, "{actual} != {expected}");
        assert!(actual.fract().abs() < 1e-9, "{actual} is not whole");
    }
}

#[test]
fn a_box_drawn_with_the_rectangle_tool_is_a_layer_of_the_frame_under_it() {
    let mut rt = opened();
    let (id, _) = frame(&rt);
    let before = order(&rt.state, id);

    tool(&mut rt, "r");
    let from = within(&rt, [20.0, 30.0]);
    let to = within(&rt, [80.0, 70.0]);
    draw(&mut rt, from, to);

    let new = made(&rt);
    // Numbered after those the page already has.
    assert!(number(&new.name, "Rectangle") > 1, "{}", new.name);
    assert_whole_near([new.transform.tx, new.transform.ty], [20.0, 30.0]);
    assert_whole_near(new.size, [60.0, 40.0]);
    let new = new.id;
    assert_eq!(order(&rt.state, id), [before.clone(), vec![new]].concat());
    assert!(rt.state.tree.is_selected(&new.to_string()));
    assert!(rt.state.unsaved);
    // The tool is used once.
    assert_eq!(rt.state.tool, None);

    undo(&mut rt);
    assert_eq!(order(&rt.state, id), before);
    redo(&mut rt);
    assert_eq!(order(&rt.state, id), [before, vec![new]].concat());
}

#[test]
fn shift_draws_even_sides_and_alt_draws_around_the_press() {
    let mut rt = opened();
    let mut numbers = Vec::new();
    for (mods, expected, size) in [
        (
            Mods {
                shift: true,
                ..Mods::NONE
            },
            [40.0, 40.0],
            [60.0, 60.0],
        ),
        (
            Mods {
                alt: true,
                ..Mods::NONE
            },
            [-20.0, 20.0],
            [120.0, 40.0],
        ),
    ] {
        tool(&mut rt, "o");
        let from = within(&rt, [40.0, 40.0]);
        let to = within(&rt, [100.0, 60.0]);
        rt.physical_input(PhysicalInput::Modifiers(mods));
        draw(&mut rt, from, to);
        rt.physical_input(PhysicalInput::Modifiers(Mods::NONE));
        let new = made(&rt);
        assert_whole_near([new.transform.tx, new.transform.ty], expected);
        assert_whole_near(new.size, size);
        numbers.push(number(&new.name, "Ellipse"));
    }
    assert_eq!(numbers[1], numbers[0] + 1);
}

#[test]
fn a_click_off_every_frame_puts_a_layer_of_the_tools_own_size_on_the_page() {
    let mut rt = opened();
    let count = rt.state.current_page().unwrap().layers.len();
    let at = within(&rt, [-60.0, -40.0]);

    tool(&mut rt, "f");
    let point = over(&rt, at);
    click(&mut rt, point);

    let layers = &rt.state.current_page().unwrap().layers;
    assert_eq!(layers.len(), count + 1);
    let new = made(&rt);
    assert_eq!(new.id, layers[count].id);
    assert!(new.name.starts_with("Frame "), "{}", new.name);
    assert_whole_near([new.transform.tx, new.transform.ty], at);
    assert_whole_near(new.size, [100.0, 100.0]);
    // The frame takes what is made over it.
    let inner = [at[0] + 10.0, at[1] + 10.0];
    assert_eq!(
        frame_at(rt.state.current_page().unwrap(), inner),
        Some(new.id)
    );
}

#[test]
fn a_new_text_is_typed_where_it_stands_and_takes_the_size_of_what_is_typed() {
    let mut rt = opened();
    let at = within(&rt, [-60.0, -40.0]);

    tool(&mut rt, "t");
    let point = over(&rt, at);
    click(&mut rt, point);
    let new = made(&rt);
    let (id, [width, height]) = (new.id, new.size);
    assert_eq!(new.text.as_ref().unwrap().characters, "Text");
    assert!(width > 0.0 && height > 0.0);

    assert_eq!(rt.state.writing, Some(id));
    // The field has the keys, with what it holds selected: letters are not tools there.
    for character in "Rotor frames".chars() {
        press(&mut rt, Key::Text(character.to_string()));
    }
    let typed = layer(&rt.state, id);
    assert_eq!(typed.text.as_ref().unwrap().characters, "Rotor frames");
    assert!(typed.size[0] > width, "{} <= {width}", typed.size[0]);
    let shown = rt.state.inspector.width_value();
    assert_eq!(shown.map(f64::to_bits), Some(typed.size[0].to_bits()));
    assert_eq!(rt.state.tool, None);
}

#[test]
fn in_auto_layout_a_new_layer_takes_the_turn_it_was_drawn_at() {
    let mut rt = opened();
    let page = rt.state.current_page().unwrap();
    let column = named(&page.layers, "Title + Description").unwrap();
    let stack = column.stack.as_deref().unwrap();
    assert_eq!(stack.direction, Direction::Vertical);
    let column_id = column.id;
    let before = order(&rt.state, column_id);
    // A point of the column itself, between its first child and the next.
    let (_, world) = page.with_world(column_id).unwrap();
    let [first, second] = [0, 1].map(|at| &column.children[at].transform);
    let below = first.ty + column.children[0].size[1];
    assert!(second.ty > below, "the column has no gap");
    let (x, y) = world.apply(column.size[0] / 2.0, (below + second.ty) / 2.0);
    assert_eq!(frame_at(page, [x, y]), Some(column_id));

    tool(&mut rt, "r");
    draw(&mut rt, [x, y], [x + 30.0, y + 20.0]);

    let new = rt.state.selected().unwrap();
    let mut expected = before.clone();
    expected.insert(1, new);
    assert_eq!(order(&rt.state, column_id), expected);
    assert!(flow_of(rt.state.current_page().unwrap(), new).is_some());
    undo(&mut rt);
    assert_eq!(order(&rt.state, column_id), before);
}

#[test]
fn escape_and_v_put_the_tool_away() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    reach(&mut rt, at);

    tool(&mut rt, "r");
    press(&mut rt, Key::Escape);
    // The first Escape only puts the tool away.
    assert_eq!(rt.state.tool, None);
    assert_eq!(rt.state.selection, [id]);
    tool(&mut rt, "o");
    tool(&mut rt, "v");
    reach(&mut rt, at);
    assert!(!rt.state.unsaved);
}
