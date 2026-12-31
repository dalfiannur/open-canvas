//! Components: made by their key, placed from the Assets panel, followed by their instances,
//! and left behind by a detach.

use super::*;

/// Presses the command key and alt with `key`.
fn chord(rt: &mut Runtime<Editor>, key: char, shift: bool) {
    rt.key(KeyEvent {
        key: Key::Command(key),
        mods: Mods {
            cmd: true,
            alt: true,
            shift,
            ..Mods::NONE
        },
    });
    settle(rt);
}

/// A window with a new frame above the design that holds a rectangle, made a component.
fn made() -> (Runtime<Editor>, u32, u32) {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    press(&mut rt, Key::Text("f".into()));
    drag_freely(&mut rt, [left + 40.0, top + 20.0], [120.0, 60.0]);
    let main = rt.state.selected().unwrap();
    press(&mut rt, Key::Text("r".into()));
    drag_freely(&mut rt, [left + 60.0, top + 30.0], [40.0, 30.0]);
    let inside = rt.state.selected().unwrap();
    rt.state.select(Some(main));
    rt.invalidate();
    settle(&mut rt);
    chord(&mut rt, 'k', false);
    (rt, main, inside)
}

/// Opens the Assets tab, and returns the key of the row of the component `main`.
fn show_assets(rt: &mut Runtime<Editor>, main: u32) -> String {
    let row = guid_of(&rt.state, main).to_string();
    rt.click("tab-Assets");
    settle(rt);
    row
}

fn guid_of(editor: &Editor, main: u32) -> u64 {
    let name = &layer(editor, main).name;
    let document = editor.document.as_ref().unwrap();
    document
        .components(&editor.history)
        .into_iter()
        .find(|component| component.page == editor.page && component.name == *name)
        .unwrap()
        .guid
}

/// The instances of the component `main` on the page.
fn instances(editor: &Editor, main: u32) -> Vec<u32> {
    let guid = guid_of(editor, main);
    fn walk(layers: &[Layer], guid: u64, found: &mut Vec<u32>) {
        for layer in layers {
            if layer.component == Some(guid) {
                found.push(layer.id);
            }
            walk(&layer.children, guid, found);
        }
    }
    let mut found = Vec::new();
    walk(&editor.current_page().unwrap().layers, guid, &mut found);
    found
}

#[test]
fn an_instance_is_placed_from_the_assets_and_follows_its_component() {
    let (mut rt, main, inside) = made();
    assert_eq!(layer(&rt.state, main).kind, "Symbol");
    assert_eq!(rt.state.notice, None);
    let row = show_assets(&mut rt, main);
    rt.click(&row);
    settle(&mut rt);
    let placed = rt.state.selected().unwrap();
    assert_eq!(instances(&rt.state, main), [placed]);
    assert_eq!(layer(&rt.state, placed).children.len(), 1);

    // What is typed for the component shows in the instance once it is taken.
    rt.state.select(Some(inside));
    rt.invalidate();
    settle(&mut rt);
    enter(&mut rt, "x", "7");
    assert_eq!(layer(&rt.state, placed).children[0].transform.tx, 7.0);
    // And so does the way back.
    undo(&mut rt);
    assert_eq!(
        layer(&rt.state, placed).children[0].transform.tx,
        layer(&rt.state, inside).transform.tx
    );
}

#[test]
fn a_component_dragged_from_the_assets_lands_where_it_is_let_go() {
    let (mut rt, main, _) = made();
    let row = show_assets(&mut rt, main);
    let (x, y) = rt.find(&row).unwrap();
    let [left, top] = canvas_corner(&rt);
    let drop = [left + 300.0, top + 50.0];
    drag(&mut rt, [x, y], [drop[0] - x, drop[1] - y]);
    let placed = rt.state.selected().unwrap();
    assert_eq!(instances(&rt.state, main), [placed]);
    let middle = middle_of(&rt, placed);
    assert!((middle[0] - drop[0]).abs() < 2.0 && (middle[1] - drop[1]).abs() < 2.0);
}

#[test]
fn an_instance_leads_to_its_component_and_is_detached_into_a_frame() {
    let (mut rt, main, _) = made();
    shortcut(&mut rt, 'd', false);
    // A copy of a component is an instance of it.
    let copy = rt.state.selected().unwrap();
    assert_eq!(instances(&rt.state, main), [copy]);

    chord(&mut rt, 'k', true);
    assert_eq!(rt.state.selected(), Some(main));

    rt.state.select(Some(copy));
    rt.invalidate();
    settle(&mut rt);
    chord(&mut rt, 'b', false);
    let frame = rt.state.selected().unwrap();
    assert_eq!(layer(&rt.state, frame).kind, "Frame");
    assert!(!layer(&rt.state, frame).children[0].in_instance);
    assert!(instances(&rt.state, main).is_empty());

    undo(&mut rt);
    assert_eq!(instances(&rt.state, main), [copy]);
}

#[test]
fn a_shape_made_a_component_is_put_in_one_named_as_it_is() {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    press(&mut rt, Key::Text("r".into()));
    drag_freely(&mut rt, [left + 40.0, top + 20.0], [80.0, 40.0]);
    let shape = rt.state.selected().unwrap();
    let name = layer(&rt.state, shape).name.clone();
    chord(&mut rt, 'k', false);
    let made = rt.state.selected().unwrap();
    assert_eq!(layer(&rt.state, made).kind, "Symbol");
    assert_eq!(layer(&rt.state, made).name, name);
    assert_eq!(layer(&rt.state, made).children[0].id, shape);
    // One step, taken back at once.
    undo(&mut rt);
    assert!(rt.state.current_page().unwrap().with_world(made).is_none());
    assert_eq!(layer(&rt.state, shape).name, name);
}
