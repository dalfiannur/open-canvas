//! Hiding paints and effects, a stroke's position, clipping, pages, framing a selection, and
//! the hand tool.

use open_pencil_native_model::{
    document::StrokeSide,
    history::{PaintList, effect_entries},
    paint::Rgba,
};

use super::*;

/// A window with a new rectangle above the design, selected.
fn with_rectangle() -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    press(&mut rt, Key::Text("r".into()));
    drag_freely(&mut rt, [left + 40.0, top + 20.0], [120.0, 60.0]);
    let id = rt.state.selected().unwrap();
    (rt, id)
}

fn choose(rt: &mut Runtime<Editor>, key: &str) {
    rt.click(key);
    settle(rt);
}

/// The names of the pages listed, in order.
fn listed(editor: &Editor) -> Vec<String> {
    let document = editor.document.as_ref().unwrap();
    document
        .page_order()
        .into_iter()
        .map(|page| document.pages[page].name.clone())
        .collect()
}

/// The window point in the middle of the element keyed `key`.
fn centre(rt: &Runtime<Editor>, key: &str) -> [f32; 2] {
    let (x, y) = rt.find(key).unwrap();
    [x, y]
}

#[test]
fn a_paint_and_an_effect_are_switched_off_and_on() {
    let (mut rt, id) = with_rectangle();
    choose(&mut rt, "Hide Fill 0");
    assert!(layer(&rt.state, id).fills.is_empty());
    assert!(!PaintList::Fills.entries(layer(&rt.state, id))[0].shown);
    choose(&mut rt, "Show Fill 0");
    assert_eq!(layer(&rt.state, id).fills.len(), 1);

    choose(&mut rt, "Add Effect");
    press(&mut rt, Key::Escape);
    rt.state.select(Some(id));
    rt.invalidate();
    settle(&mut rt);
    choose(&mut rt, "Hide Effect 0");
    assert!(layer(&rt.state, id).effects.is_empty());
    assert_eq!(effect_entries(layer(&rt.state, id)).len(), 1);
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).effects.len(), 1);
}

#[test]
fn a_strokes_position_is_picked_from_its_menu() {
    let (mut rt, id) = with_rectangle();
    choose(&mut rt, "Add Stroke");
    press(&mut rt, Key::Escape);
    rt.state.select(Some(id));
    rt.invalidate();
    settle(&mut rt);
    choose(&mut rt, "stroke-position");
    choose(&mut rt, "Outside");
    assert_eq!(layer(&rt.state, id).stroke_side, StrokeSide::Outside);
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).stroke_side, StrokeSide::Inside);
}

#[test]
fn a_frames_clipping_is_switched_by_its_checkbox() {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    press(&mut rt, Key::Text("f".into()));
    drag_freely(&mut rt, [left + 40.0, top + 20.0], [120.0, 60.0]);
    let frame = rt.state.selected().unwrap();
    assert!(layer(&rt.state, frame).clips);
    choose(&mut rt, "clip");
    assert!(!layer(&rt.state, frame).clips);
}

#[test]
fn the_page_color_is_set_with_nothing_selected() {
    let mut rt = opened();
    choose(&mut rt, "page-color");
    enter(&mut rt, "alpha", "50");
    let color = |rt: &Runtime<Editor>| rt.state.current_page().unwrap().background.unwrap();
    let Rgba([r, _, _, a]) = color(&rt);
    assert_eq!((r.to_bits(), a), ((30.0_f32 / 255.0).to_bits(), 0.5));
    assert!(rt.state.unsaved);
    undo(&mut rt);
    assert_eq!(color(&rt).0[3], 1.0);
}

#[test]
fn a_page_is_added_renamed_and_deleted() {
    let mut rt = opened();
    // The library's canvas is not listed.
    assert_eq!(listed(&rt.state), ["Page 1"]);
    choose(&mut rt, "Add new page");
    assert_eq!(listed(&rt.state), ["Page 1", "Page 2"]);
    let added = rt.state.page;
    assert_ne!(added, 0);
    assert!(rt.state.current_page().unwrap().layers.is_empty());

    let row = format!("page-{added}");
    // The list grows into its new height, which takes time to pass.
    rt.frame(1.0);
    rt.frame(2.0);
    let at = centre(&rt, &row);
    click(&mut rt, at);
    click(&mut rt, at);
    for character in "Icons".chars() {
        press(&mut rt, Key::Text(character.to_string()));
    }
    press(&mut rt, Key::Enter);
    assert_eq!(listed(&rt.state), ["Page 1", "Icons"]);

    let [x, y] = centre(&rt, &row);
    rt.secondary_down(x, y);
    rt.secondary_up(x, y);
    settle(&mut rt);
    choose(&mut rt, "delete-page");
    assert_eq!(listed(&rt.state), ["Page 1"]);
    assert_eq!(rt.state.page, 0);
    undo(&mut rt);
    assert_eq!(listed(&rt.state), ["Page 1", "Icons"]);
    // And the name, then the page itself.
    undo(&mut rt);
    undo(&mut rt);
    assert_eq!(listed(&rt.state), ["Page 1"]);
    assert_eq!(rt.state.page, 0);
    redo(&mut rt);
    assert_eq!(listed(&rt.state), ["Page 1", "Page 2"]);
}

#[test]
fn ctrl_alt_g_frames_the_selection_without_auto_layout() {
    let (mut rt, id) = with_rectangle();
    rt.key(KeyEvent {
        key: Key::Command('g'),
        mods: Mods {
            cmd: true,
            alt: true,
            ..Mods::NONE
        },
    });
    settle(&mut rt);
    let frame = rt.state.selected().unwrap();
    let framed = layer(&rt.state, frame);
    assert_eq!(framed.kind, "Frame");
    assert!(!framed.fits_children && framed.stack.is_none() && framed.fills.is_empty());
    assert_eq!(framed.children[0].id, id);
    assert_eq!(framed.size, layer(&rt.state, id).size);
    undo(&mut rt);
    assert!(rt.state.current_page().unwrap().with_world(frame).is_none());
}

#[test]
fn the_hand_moves_the_view_and_leaves_the_layers() {
    let (mut rt, id) = with_rectangle();
    let held = position(&rt.state, id);
    let pan = rt.state.view.pan;
    press(&mut rt, Key::Text("h".into()));
    let at = middle_of(&rt, id);
    drag(&mut rt, at, [30.0, 10.0]);
    assert_eq!(position(&rt.state, id), held);
    assert_eq!(rt.state.view.pan, [pan[0] + 30.0, pan[1] + 10.0]);
    press(&mut rt, Key::Text("v".into()));
    let at = middle_of(&rt, id);
    drag_freely(&mut rt, at, [30.0, 10.0]);
    assert_ne!(position(&rt.state, id), held);
}

#[test]
fn a_page_is_dragged_to_another_place_and_duplicated_from_its_menu() {
    let mut rt = opened();
    choose(&mut rt, "Add new page");
    let added = rt.state.page;
    rt.frame(1.0);
    rt.frame(2.0);
    assert_eq!(listed(&rt.state), ["Page 1", "Page 2"]);

    // Onto the upper half of the first page's row.
    let from = centre(&rt, &format!("page-{added}"));
    let [x, y] = centre(&rt, "page-0");
    drag(&mut rt, from, [x - from[0], y - 8.0 - from[1]]);
    assert_eq!(listed(&rt.state), ["Page 2", "Page 1"]);
    undo(&mut rt);
    assert_eq!(listed(&rt.state), ["Page 1", "Page 2"]);

    let [x, y] = centre(&rt, "page-0");
    rt.secondary_down(x, y);
    rt.secondary_up(x, y);
    settle(&mut rt);
    choose(&mut rt, "duplicate-page");
    assert_eq!(listed(&rt.state), ["Page 1", "Copy of Page 1", "Page 2"]);
    // The copy is shown, with what the page holds.
    assert_eq!(rt.state.current_page().unwrap().name, "Copy of Page 1");
    assert!(!rt.state.current_page().unwrap().layers.is_empty());
    undo(&mut rt);
    assert_eq!(listed(&rt.state), ["Page 1", "Page 2"]);
}
