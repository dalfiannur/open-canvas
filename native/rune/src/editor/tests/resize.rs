//! Resizing by the handles of the selection's box.

use rune::{Cursor, PhysicalInput};

use super::*;

/// The window point over the corner or side of a layer that `handle` names.
#[expect(clippy::cast_possible_truncation, reason = "window points")]
pub(super) fn handle_of(rt: &Runtime<Editor>, id: u32, [across, down]: [i8; 2]) -> [f32; 2] {
    let (layer, to_page) = rt.state.current_page().unwrap().with_world(id).unwrap();
    let at = |side: i8, length: f64| length * f64::from(side + 1) / 2.0;
    let (x, y) = to_page.apply(at(across, layer.size[0]), at(down, layer.size[1]));
    let (x, y) = rt.state.view.transform(canvas_corner(rt)).apply(x, y);
    [x as f32, y as f32]
}

/// The fixture with its free text selected and four times its size.
fn selected() -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    look_at(&mut rt, id);
    rt.state.select(Some(id));
    settle(&mut rt);
    (rt, id)
}

/// Holds these modifier keys until told otherwise.
fn hold(rt: &mut Runtime<Editor>, mods: Mods) {
    rt.physical_input(PhysicalInput::Modifiers(mods));
}

pub(super) fn bounds(editor: &Editor, id: u32) -> [f64; 4] {
    let [x, y] = position(editor, id);
    let [width, height] = layer(editor, id).size;
    [x, y, width, height]
}

#[test]
fn a_dragged_corner_and_side_resize_the_selection_in_steps_that_undo() {
    let (mut rt, id) = selected();
    let [x, y, width, height] = bounds(&rt.state, id);

    let corner = handle_of(&rt, id, [1, 1]);
    drag_freely(&mut rt, corner, [40.0, 20.0]);
    let grown = bounds(&rt.state, id);
    assert_near(
        grown,
        [x, y, (width + 10.0).round(), (height + 5.0).round()],
    );

    // The left side takes the position with it.
    let side = handle_of(&rt, id, [-1, 0]);
    drag_freely(&mut rt, side, [-32.0, 12.0]);
    let [left, top, wider, kept] = bounds(&rt.state, id);
    assert_near([top, kept], [grown[1], grown[3]]);
    assert_near([left + wider], [grown[0] + grown[2]]);
    assert_near([wider], [(grown[2] + 8.0).round()]);

    undo(&mut rt);
    assert_near(bounds(&rt.state, id), grown);
    undo(&mut rt);
    assert_near(bounds(&rt.state, id), [x, y, width, height]);
    assert_eq!(rt.state.selected(), Some(id));
}

#[test]
fn shift_keeps_the_proportions_and_alt_the_middle() {
    let (mut rt, id) = selected();
    let [x, y, width, height] = bounds(&rt.state, id);

    hold(
        &mut rt,
        Mods {
            shift: true,
            ..Mods::NONE
        },
    );
    let side = handle_of(&rt, id, [1, 0]);
    // As far again as it is wide, at the view's four times.
    drag(&mut rt, side, [480.0, 0.0]);
    hold(&mut rt, Mods::NONE);
    let [_, _, wider, taller] = bounds(&rt.state, id);
    assert_near([wider / taller], [width / height]);
    assert!(wider > width * 1.5);
    undo(&mut rt);

    hold(
        &mut rt,
        Mods {
            alt: true,
            ..Mods::NONE
        },
    );
    let side = handle_of(&rt, id, [1, 0]);
    drag(&mut rt, side, [20.0, 0.0]);
    hold(&mut rt, Mods::NONE);
    let [left, top, wider, _] = bounds(&rt.state, id);
    assert_near([left + wider / 2.0, top], [x + width / 2.0, y]);
    assert_near([wider], [(width + 10.0).round()]);
}

#[test]
fn a_press_on_a_handle_that_stays_put_moves_nothing_and_shows_its_cursor() {
    let (mut rt, id) = selected();
    let before = bounds(&rt.state, id);
    let [x, y] = handle_of(&rt, id, [1, 1]);
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert_eq!(rt.cursor(), Cursor::ResizeNwse);

    click(&mut rt, [x, y]);
    assert_near(bounds(&rt.state, id), before);
    assert_eq!(rt.state.selected(), Some(id));
}
