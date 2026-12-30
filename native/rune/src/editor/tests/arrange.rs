//! Aligning and spacing the selection, by the panel's buttons and Figma's keys.

use super::*;

fn chord(rt: &mut Runtime<Editor>, letter: &str, shift: bool) {
    rt.key(KeyEvent {
        key: Key::Text(letter.into()),
        mods: Mods {
            alt: true,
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

/// A window with three rectangles of the page selected, scattered over the canvas above the
/// design.
fn with_three() -> (Runtime<Editor>, [u32; 3]) {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    let ids = [[40.0, 30.0], [120.0, 50.0], [330.0, 70.0]].map(|[x, y]| {
        press(&mut rt, Key::Text("r".into()));
        click(&mut rt, [left + x, top + y]);
        rt.state.selected().unwrap()
    });
    rt.state.choose(ids.to_vec());
    settle(&mut rt);
    (rt, ids)
}

fn places(rt: &Runtime<Editor>, ids: [u32; 3]) -> [[f64; 2]; 3] {
    ids.map(|id| position(&rt.state, id).map(f64::round))
}

#[test]
fn a_button_aligns_the_selection_and_one_undo_takes_it_back() {
    let (mut rt, ids) = with_three();
    let before = places(&rt, ids);

    rt.click("Align top");
    settle(&mut rt);
    let [one, two, three] = places(&rt, ids);
    assert_eq!([one[1], two[1], three[1]], [before[0][1]; 3]);
    assert_eq!(
        [one[0], two[0], three[0]],
        [before[0][0], before[1][0], before[2][0]]
    );

    undo(&mut rt);
    assert_eq!(places(&rt, ids), before);
}

#[test]
fn figmas_keys_align_and_space() {
    let (mut rt, ids) = with_three();
    let before = places(&rt, ids);

    chord(&mut rt, "h", true);
    let spread = places(&rt, ids);
    assert_eq!([spread[0], spread[2]], [before[0], before[2]]);
    assert_eq!(
        spread[1][0],
        f64::midpoint(before[0][0], before[2][0]).round()
    );

    // Not the move tool, whose key has no Alt.
    chord(&mut rt, "v", false);
    let level = places(&rt, ids);
    assert_eq!([level[0][1], level[1][1]], [level[2][1]; 2]);
    assert_eq!(rt.state.selection, ids);
}

#[test]
fn a_layer_alone_aligns_to_its_frame() {
    let mut rt = opened();
    let frame = &rt.state.current_page().unwrap().layers[0];
    let logo = frame.children.iter().find(|child| child.name == "Logo");
    let (width, logo) = (frame.size[0], logo.unwrap().id);
    rt.state.choose(vec![logo]);
    settle(&mut rt);

    rt.click("Align right");
    settle(&mut rt);
    let moved = layer(&rt.state, logo);
    assert_eq!((moved.transform.tx + moved.size[0]).round(), width.round());
}
