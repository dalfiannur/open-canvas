//! Adding, changing, and removing fills and strokes in the properties panel.

use open_pencil_native_model::paint::{Fill, Rgba};

use super::*;

/// A window with a new rectangle selected: one gray fill and no stroke.
fn with_a_rectangle() -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    press(&mut rt, Key::Text("r".into()));
    let [left, top] = canvas_corner(&rt);
    click(&mut rt, [left + 40.0, top + 40.0]);
    let id = rt.state.selected().unwrap();
    (rt, id)
}

fn colors(paints: &[Fill]) -> Vec<[f32; 4]> {
    paints
        .iter()
        .map(|paint| match paint {
            Fill::Solid(Rgba(color)) => *color,
            other => panic!("not solid: {other:?}"),
        })
        .collect()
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

#[test]
fn a_stroke_is_added_with_a_weight_that_shows_and_undone_at_once() {
    let (mut rt, id) = with_a_rectangle();
    assert!(layer(&rt.state, id).strokes.is_empty());

    rt.click("Add Stroke");
    settle(&mut rt);
    let added = layer(&rt.state, id);
    assert_eq!(colors(&added.strokes), [[0.0, 0.0, 0.0, 1.0]]);
    assert!((added.stroke_weight - 1.0).abs() < f32::EPSILON);

    // Its color is open, ready to be changed.
    enter(&mut rt, "alpha", "40");
    let shaded = colors(&layer(&rt.state, id).strokes);
    assert!((shaded[0][3] - 0.4).abs() < 1e-6, "{shaded:?}");

    // A press on the canvas takes the keys back from the field.
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    undo(&mut rt);
    assert_eq!(colors(&layer(&rt.state, id).strokes)[0][3], 1.0);
    undo(&mut rt);
    let undone = layer(&rt.state, id);
    assert!(undone.strokes.is_empty());
    assert_eq!(rt.state.selected(), Some(id));
}

#[test]
fn a_fill_is_removed_and_added_again() {
    let (mut rt, id) = with_a_rectangle();
    let gray = colors(&layer(&rt.state, id).fills);
    assert_eq!(gray.len(), 1);

    rt.click("Remove Fill 0");
    settle(&mut rt);
    assert!(layer(&rt.state, id).fills.is_empty());
    undo(&mut rt);
    assert_eq!(colors(&layer(&rt.state, id).fills), gray);

    rt.click("Add Fill");
    settle(&mut rt);
    assert_eq!(colors(&layer(&rt.state, id).fills), [gray[0], gray[0]]);
    rt.click("Remove Fill 1");
    settle(&mut rt);
    assert_eq!(colors(&layer(&rt.state, id).fills), gray);
}
