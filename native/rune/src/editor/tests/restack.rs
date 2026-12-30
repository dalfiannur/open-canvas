//! `[` and `]` over the selection.

use super::*;

fn bracket(rt: &mut Runtime<Editor>, key: char, ctrl: bool) {
    let (key, mods) = if ctrl {
        let mods = Mods {
            cmd: true,
            ..Mods::NONE
        };
        (Key::Command(key), mods)
    } else {
        (Key::Text(key.to_string()), Mods::NONE)
    };
    rt.key(KeyEvent { key, mods });
    settle(rt);
}

/// A window with three rectangles of the page, the last made on top.
fn with_three() -> (Runtime<Editor>, [u32; 3]) {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    let ids = [40.0, 120.0, 330.0].map(|x| {
        press(&mut rt, Key::Text("r".into()));
        click(&mut rt, [left + x, top + 30.0]);
        rt.state.selected().unwrap()
    });
    (rt, ids)
}

/// The three, the bottom one first.
fn order(rt: &Runtime<Editor>, ids: [u32; 3]) -> Vec<u32> {
    let layers = &rt.state.current_page().unwrap().layers;
    layers
        .iter()
        .map(|layer| layer.id)
        .filter(|id| ids.contains(id))
        .collect()
}

#[test]
fn brackets_take_a_layer_to_the_back_and_front_or_one_step() {
    let (mut rt, ids) = with_three();
    let [one, two, three] = ids;
    assert_eq!(order(&rt, ids), [one, two, three]);

    bracket(&mut rt, '[', true);
    assert_eq!(order(&rt, ids), [one, three, two]);
    bracket(&mut rt, ']', true);
    assert_eq!(order(&rt, ids), [one, two, three]);
    bracket(&mut rt, '[', false);
    assert_eq!(order(&rt, ids), [three, one, two]);
    assert_eq!(rt.state.selected(), Some(three));
    bracket(&mut rt, ']', false);
    assert_eq!(order(&rt, ids), [one, two, three]);
}

#[test]
fn several_are_restacked_as_one_step_from_the_tree_too() {
    let (mut rt, ids) = with_three();
    let [one, two, three] = ids;
    rt.state.choose(vec![one, two]);
    settle(&mut rt);
    rt.click(&two.to_string());
    settle(&mut rt);
    rt.state.choose(vec![one, two]);
    settle(&mut rt);

    bracket(&mut rt, ']', false);
    assert_eq!(order(&rt, ids), [three, one, two]);
    rt.key(KeyEvent {
        key: Key::Command('z'),
        mods: Mods {
            cmd: true,
            ..Mods::NONE
        },
    });
    settle(&mut rt);
    assert_eq!(order(&rt, ids), [one, two, three]);
}
