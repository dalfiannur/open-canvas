//! The arrow keys over a selection.

use open_pencil_native_model::layout::Direction;
use rune::{PhysicalInput, PhysicalKeyCode};

use super::*;

fn key(rt: &mut Runtime<Editor>, key: Key, shift: bool) {
    rt.key(KeyEvent {
        key,
        mods: Mods {
            shift,
            ..Mods::NONE
        },
    });
    settle(rt);
}

fn undo(rt: &mut Runtime<Editor>) {
    rt.key(KeyEvent {
        key: Key::Command('z'),
        mods: Mods {
            cmd: true,
            ..Mods::NONE
        },
    });
    settle(rt);
}

/// A window with a new rectangle selected, on the page and in no layout.
fn with_a_rectangle() -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    press(&mut rt, Key::Text("r".into()));
    let [left, top] = canvas_corner(&rt);
    click(&mut rt, [left + 40.0, top + 40.0]);
    let id = rt.state.selected().unwrap();
    (rt, id)
}

fn moved(rt: &Runtime<Editor>, id: u32, from: [f64; 2]) -> [f64; 2] {
    let now = position(&rt.state, id);
    [now[0] - from[0], now[1] - from[1]].map(f64::round)
}

#[test]
fn an_arrow_moves_by_one_and_with_shift_by_ten_each_press_a_step() {
    let (mut rt, id) = with_a_rectangle();
    let from = position(&rt.state, id);

    key(&mut rt, Key::Right, false);
    key(&mut rt, Key::Down, true);
    assert_eq!(moved(&rt, id, from), [1.0, 10.0]);
    key(&mut rt, Key::Left, true);
    key(&mut rt, Key::Up, false);
    assert_eq!(moved(&rt, id, from), [-9.0, 9.0]);

    undo(&mut rt);
    assert_eq!(moved(&rt, id, from), [-9.0, 10.0]);
}

#[test]
fn layers_nudged_together_go_back_together() {
    let (mut rt, first) = with_a_rectangle();
    command_d(&mut rt);
    let second = rt.state.selected().unwrap();
    rt.state.choose(vec![first, second]);
    settle(&mut rt);
    let from = [first, second].map(|id| position(&rt.state, id));

    key(&mut rt, Key::Right, true);
    for (id, from) in [first, second].into_iter().zip(from) {
        assert_eq!(moved(&rt, id, from), [10.0, 0.0]);
    }
    undo(&mut rt);
    for (id, from) in [first, second].into_iter().zip(from) {
        assert_eq!(moved(&rt, id, from), [0.0, 0.0]);
    }
}

fn command_d(rt: &mut Runtime<Editor>) {
    rt.key(KeyEvent {
        key: Key::Command('d'),
        mods: Mods {
            cmd: true,
            ..Mods::NONE
        },
    });
    settle(rt);
}

/// The first of two or more layers a row or a column places, and which of the two it is.
fn first_in_a_stack(layers: &[Layer]) -> Option<(u32, Direction)> {
    layers.iter().find_map(|layer| {
        let flow: Vec<&Layer> = layer
            .children
            .iter()
            .filter(|child| child.visible && !child.place.absolute && !child.in_instance)
            .collect();
        layer
            .stack
            .as_ref()
            .filter(|stack| stack.direction != Direction::Grid && flow.len() > 1)
            .map(|stack| (flow[0].id, stack.direction))
            .or_else(|| first_in_a_stack(&layer.children))
    })
}

#[test]
fn an_arrow_gives_what_auto_layout_places_another_turn() {
    let mut rt = opened();
    let page = rt.state.current_page().unwrap();
    let (child, direction) = first_in_a_stack(&page.layers).unwrap();
    rt.state.choose(vec![child]);
    settle(&mut rt);
    let order = |rt: &Runtime<Editor>| {
        let page = rt.state.current_page().unwrap();
        let siblings = &page.parent_of(child).unwrap().children;
        siblings.iter().position(|held| held.id == child).unwrap()
    };
    let at = order(&rt);
    let (along, across) = if direction == Direction::Horizontal {
        (Key::Right, Key::Down)
    } else {
        (Key::Down, Key::Right)
    };

    // Across the stack leads nowhere.
    key(&mut rt, across, false);
    assert_eq!(order(&rt), at);
    key(&mut rt, along, false);
    assert!(order(&rt) > at);
    undo(&mut rt);
    assert_eq!(order(&rt), at);
}

#[test]
fn arrows_from_the_tree_move_the_selected_layer() {
    let mut rt = opened();
    press(&mut rt, Key::Text("r".into()));
    let [left, top] = canvas_corner(&rt);
    click(&mut rt, [left + 40.0, top + 40.0]);
    let id = rt.state.selected().unwrap();
    let from = position(&rt.state, id);
    // The row takes the keys.
    rt.click(&id.to_string());
    settle(&mut rt);

    key(&mut rt, Key::Down, false);
    assert_eq!(moved(&rt, id, from), [0.0, 1.0]);
    assert_eq!(rt.state.selected(), Some(id));
}

#[test]
fn a_held_arrow_is_one_step() {
    let (mut rt, id) = with_a_rectangle();
    let from = position(&rt.state, id);
    for repeat in [false, true, true, true] {
        let pressed = PhysicalInput::Key {
            key: PhysicalKeyCode::ArrowRight,
            mods: Mods::NONE,
            pressed: true,
            repeat,
            text: None,
            consumed_mods: Mods::NONE,
        };
        let key = KeyEvent {
            key: Key::Right,
            mods: Mods::NONE,
        };
        rt.physical_key_input(pressed, key, None);
        settle(&mut rt);
    }
    assert_eq!(moved(&rt, id, from), [4.0, 0.0]);
    undo(&mut rt);
    assert_eq!(moved(&rt, id, from), [0.0, 0.0]);
}
