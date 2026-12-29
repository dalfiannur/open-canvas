//! What the pointer and keys do to an opened document, driven through a runtime with no window.

use std::{fs, path::PathBuf};

use open_pencil_native_model::{document::Layer, view::hit_test};
use rune::{
    CloseResponse, Env, Key, KeyEvent, Mods, QuitReason, QuitResponse, Runtime, Shell, WheelEvent,
};

use super::Editor;
use crate::{WINDOW, app};

mod delete;
mod layout;
mod resize;

const FIXTURE: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/fixtures/gold-preview.fig"
);
/// A text layer of the first page that nothing covers and no auto layout places.
const HEADLINE: &str = "free";

fn opened() -> Runtime<Editor> {
    let mut rt = app(Some(PathBuf::from(FIXTURE))).headless_runtime(WINDOW, Env::default());
    settle(&mut rt);
    rt
}

/// Builds the frame, and the one its layout asks for.
fn settle(rt: &mut Runtime<Editor>) {
    rt.frame(0.0);
    rt.frame(0.0);
}

fn named<'a>(layers: &'a [Layer], name: &str) -> Option<&'a Layer> {
    layers.iter().find_map(|layer| {
        if layer.name == name {
            Some(layer)
        } else {
            named(&layer.children, name)
        }
    })
}

fn layer_id(editor: &Editor, name: &str) -> u32 {
    named(&editor.current_page().unwrap().layers, name)
        .unwrap()
        .id
}

fn layer(editor: &Editor, id: u32) -> &Layer {
    editor.current_page().unwrap().with_world(id).unwrap().0
}

/// Where the layer sits in its parent.
fn position(editor: &Editor, id: u32) -> [f64; 2] {
    let transform = layer(editor, id).transform;
    [transform.tx, transform.ty]
}

/// The window point of the canvas's top left corner.
fn canvas_corner(rt: &Runtime<Editor>) -> [f32; 2] {
    let (x, y) = rt.find("canvas").unwrap();
    [x - rt.state.size[0] / 2.0, y - rt.state.size[1] / 2.0]
}

/// The window point over the middle of a layer.
#[expect(clippy::cast_possible_truncation, reason = "window points")]
fn middle_of(rt: &Runtime<Editor>, id: u32) -> [f32; 2] {
    let (layer, to_page) = rt.state.current_page().unwrap().with_world(id).unwrap();
    let (x, y) = to_page.apply(layer.size[0] / 2.0, layer.size[1] / 2.0);
    let (x, y) = rt.state.view.transform(canvas_corner(rt)).apply(x, y);
    [x as f32, y as f32]
}

/// Brings the middle of a layer to the middle of the canvas, four times its size.
fn look_at(rt: &mut Runtime<Editor>, id: u32) {
    rt.state.view.zoom = 4.0;
    let [left, top] = canvas_corner(rt);
    let [width, height] = rt.state.size;
    let [x, y] = middle_of(rt, id);
    rt.state.view.pan[0] += left + width / 2.0 - x;
    rt.state.view.pan[1] += top + height / 2.0 - y;
    settle(rt);
}

fn click(rt: &mut Runtime<Editor>, [x, y]: [f32; 2]) {
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(rt);
}

fn drag(rt: &mut Runtime<Editor>, [x, y]: [f32; 2], [dx, dy]: [f32; 2]) {
    rt.pointer_down(x, y);
    rt.pointer_move(x + dx / 2.0, y + dy / 2.0);
    rt.pointer_move(x + dx, y + dy);
    rt.pointer_up(x + dx, y + dy);
    settle(rt);
}

fn press(rt: &mut Runtime<Editor>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::NONE,
    });
    settle(rt);
}

/// Presses the shortcut of the platform's command key with `key`.
fn shortcut(rt: &mut Runtime<Editor>, key: char, shift: bool) {
    rt.key(KeyEvent {
        key: Key::Command(key),
        mods: Mods {
            cmd: true,
            shift,
            ..Mods::NONE
        },
    });
    settle(rt);
}

fn undo(rt: &mut Runtime<Editor>) {
    shortcut(rt, 'z', false);
}

fn redo(rt: &mut Runtime<Editor>) {
    shortcut(rt, 'z', true);
}

/// Types over what the field named `key` holds.
fn enter(rt: &mut Runtime<Editor>, key: &str, value: &str) {
    rt.click(key);
    rt.key(KeyEvent {
        key: Key::Command('a'),
        mods: Mods {
            cmd: true,
            ..Mods::NONE
        },
    });
    for character in value.chars() {
        press(rt, Key::Text(character.to_string()));
    }
    press(rt, Key::Enter);
}

fn assert_near<const N: usize>(actual: [f64; N], expected: [f64; N]) {
    for (actual, expected) in actual.into_iter().zip(expected) {
        assert!((actual - expected).abs() < 1e-3, "{actual} != {expected}");
    }
}

#[test]
fn a_press_on_a_layer_selects_it_on_the_canvas_and_in_the_tree() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    assert_eq!(rt.state.selected, Some(id));
    assert!(rt.state.tree.is_selected(&id.to_string()));

    press(&mut rt, Key::Escape);
    assert_eq!(rt.state.selected, None);
    assert!(!rt.state.tree.is_selected(&id.to_string()));
}

#[test]
fn a_drag_moves_the_layer_under_it_by_the_travel_at_the_zoom() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let [x, y] = position(&rt.state, id);
    let zoom = f64::from(rt.state.view.zoom);
    let at = middle_of(&rt, id);
    drag(&mut rt, at, [40.0, 20.0]);
    assert_near(position(&rt.state, id), [x + 40.0 / zoom, y + 20.0 / zoom]);
}

#[test]
fn a_press_that_barely_travels_moves_nothing() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let before = position(&rt.state, id);
    let at = middle_of(&rt, id);
    drag(&mut rt, at, [2.0, 1.0]);
    assert_eq!(rt.state.selected, Some(id));
    assert_near(position(&rt.state, id), before);
}

#[test]
fn a_drag_off_every_layer_pans_the_view() {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    let [x, y] = rt.state.view.pan;
    drag(&mut rt, [left + 5.0, top + 5.0], [30.0, 10.0]);
    assert_eq!(rt.state.selected, None);
    assert_near(
        rt.state.view.pan.map(f64::from),
        [f64::from(x + 30.0), f64::from(y + 10.0)],
    );
}

#[test]
fn a_drag_with_space_held_pans_over_a_layer() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let before = position(&rt.state, id);
    let [x, y] = rt.state.view.pan;
    let at = middle_of(&rt, id);
    let space = Key::Text(" ".to_owned());
    press(&mut rt, space.clone());
    drag(&mut rt, at, [30.0, 10.0]);
    assert_eq!(rt.state.selected, None);
    assert_near(position(&rt.state, id), before);
    assert_near(
        rt.state.view.pan.map(f64::from),
        [f64::from(x + 30.0), f64::from(y + 10.0)],
    );

    rt.key_up(KeyEvent {
        key: space,
        mods: Mods::NONE,
    });
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    assert_eq!(rt.state.selected, Some(id));
}

#[test]
fn a_wheel_with_ctrl_zooms_about_the_pointer() {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    let pointer = [200.0, 150.0];
    let zoom = rt.state.view.zoom;
    let under = rt.state.view.to_page(pointer);
    let mut wheel = WheelEvent::default();
    (wheel.x, wheel.y) = (left + pointer[0], top + pointer[1]);
    wheel.dy = 200.0;
    wheel.mods = Mods {
        cmd: true,
        ctrl: true,
        ..Mods::NONE
    };
    rt.wheel_event(wheel);
    settle(&mut rt);
    assert!((rt.state.view.zoom - zoom * 2.0).abs() < 1e-3);
    assert_near(rt.state.view.to_page(pointer), under);
}

#[test]
fn typed_fields_change_the_selected_layer() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    click(&mut rt, at);

    enter(&mut rt, "x", "120");
    assert_near(position(&rt.state, id), [120.0, position(&rt.state, id)[1]]);

    // A space typed into a field is its text, not the key that pans.
    enter(&mut rt, "name", "Main title");
    assert_eq!(layer(&rt.state, id).name, "Main title");
    assert!(!rt.state.space);
}

#[test]
fn unchecking_visible_hides_the_layer() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    rt.click("visible");
    settle(&mut rt);
    assert!(!layer(&rt.state, id).visible);
    // The press passes through to what is under it.
    click(&mut rt, at);
    assert_ne!(rt.state.selected, Some(id));
}

#[test]
fn each_drag_is_undone_and_redone_as_one_step() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let start = position(&rt.state, id);
    let at = middle_of(&rt, id);
    drag(&mut rt, at, [40.0, 20.0]);
    let first = position(&rt.state, id);
    let at = middle_of(&rt, id);
    drag(&mut rt, at, [10.0, 30.0]);
    let second = position(&rt.state, id);

    undo(&mut rt);
    assert_near(position(&rt.state, id), first);
    undo(&mut rt);
    assert_near(position(&rt.state, id), start);
    redo(&mut rt);
    redo(&mut rt);
    assert_near(position(&rt.state, id), second);
}

#[test]
fn a_typed_value_is_undone_with_its_field_still_focused() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let start = position(&rt.state, id);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    enter(&mut rt, "x", "120");
    undo(&mut rt);
    assert_near(position(&rt.state, id), start);
    redo(&mut rt);
    assert_near(position(&rt.state, id), [120.0, start[1]]);
}

#[test]
fn fields_typed_one_after_another_are_separate_steps() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let [_, y] = position(&rt.state, id);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    rt.click("x");
    shortcut(&mut rt, 'a', false);
    for key in ["1", "2", "0"] {
        press(&mut rt, Key::Text(key.to_owned()));
    }
    press(&mut rt, Key::Tab);
    shortcut(&mut rt, 'a', false);
    for key in ["5", "0"] {
        press(&mut rt, Key::Text(key.to_owned()));
    }
    press(&mut rt, Key::Enter);
    assert_near(position(&rt.state, id), [120.0, 50.0]);
    undo(&mut rt);
    assert_near(position(&rt.state, id), [120.0, y]);
}

#[test]
fn visiting_a_field_records_nothing() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    drag(&mut rt, at, [33.0, 17.0]);
    let moved = position(&rt.state, id);
    let start = {
        undo(&mut rt);
        let start = position(&rt.state, id);
        redo(&mut rt);
        start
    };
    // The field shows the position rounded; leaving it must not take that as an edit.
    rt.click("x");
    settle(&mut rt);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    assert_near(position(&rt.state, id), moved);
    undo(&mut rt);
    assert_near(position(&rt.state, id), start);
}

#[test]
fn undo_shows_a_hidden_layer_again_in_the_tree_too() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    rt.click("visible");
    settle(&mut rt);
    undo(&mut rt);
    assert!(layer(&rt.state, id).visible);
    let row = rt.state.tree.get(&id.to_string()).unwrap();
    assert!(row.is_visible());
}

#[test]
fn undo_goes_back_to_the_page_of_the_edit_and_selects_the_layer() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let start = position(&rt.state, id);
    let at = middle_of(&rt, id);
    drag(&mut rt, at, [40.0, 20.0]);
    press(&mut rt, Key::PageDown);
    assert_eq!(rt.state.page, 1);
    undo(&mut rt);
    assert_eq!((rt.state.page, rt.state.selected), (0, Some(id)));
    assert_near(position(&rt.state, id), start);
}

/// A copy of the fixture in a folder of its own, which saving writes to.
struct Copy(PathBuf);

impl Copy {
    fn new(name: &str) -> Self {
        let folder = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target/test-saves")
            .join(format!("{name}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        fs::copy(FIXTURE, folder.join("design.fig")).unwrap();
        Self(folder)
    }

    fn file(&self) -> PathBuf {
        self.0.join("design.fig")
    }

    fn open(&self) -> Runtime<Editor> {
        let mut rt = app(Some(self.file())).headless_runtime(WINDOW, Env::default());
        settle(&mut rt);
        rt
    }
}

impl Drop for Copy {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn save(rt: &mut Runtime<Editor>) {
    shortcut(rt, 's', false);
    assert_eq!(rt.state.error, None);
}

#[test]
fn saving_writes_the_edits_to_the_file_and_keeps_what_it_held() {
    let copy = Copy::new("edits");
    let mut rt = copy.open();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    enter(&mut rt, "name", "Judul");
    assert!(rt.state.unsaved);
    save(&mut rt);
    assert!(!rt.state.unsaved);
    let original = fs::read(FIXTURE).unwrap();
    assert_ne!(fs::read(copy.file()).unwrap(), original);
    assert_eq!(fs::read(copy.0.join("design.fig.bak")).unwrap(), original);
    assert_eq!(layer_id(&copy.open().state, "Judul"), id);

    // The layer keeps its id, so the history still reaches it.
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).name, HEADLINE);
    save(&mut rt);
    assert_eq!(layer_id(&copy.open().state, HEADLINE), id);
    assert_eq!(fs::read(copy.0.join("design.fig.bak")).unwrap(), original);
}

#[test]
fn saving_with_a_value_still_being_typed_writes_it() {
    let copy = Copy::new("typing");
    let mut rt = copy.open();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    rt.click("x");
    shortcut(&mut rt, 'a', false);
    for key in ["7", "7"] {
        press(&mut rt, Key::Text(key.to_owned()));
    }
    save(&mut rt);
    let saved = copy.open();
    assert_near([position(&saved.state, id)[0]], [77.0]);
}

#[test]
fn a_layer_inside_an_instance_stays_where_its_component_puts_it() {
    let mut rt = opened();
    let inside = {
        let page = rt.state.current_page().unwrap();
        let mut pending: Vec<&Layer> = page.layers.iter().collect();
        std::iter::from_fn(|| {
            let layer = pending.pop()?;
            pending.extend(&layer.children);
            Some(layer)
        })
        .filter(|layer| layer.in_instance)
        .find(|layer| {
            let (_, to_page) = page.with_world(layer.id).unwrap();
            let (x, y) = to_page.apply(layer.size[0] / 2.0, layer.size[1] / 2.0);
            hit_test(page, [x, y]) == Some(layer.id)
        })
        .unwrap()
        .id
    };
    let before = position(&rt.state, inside);
    let at = middle_of(&rt, inside);
    drag(&mut rt, at, [40.0, 20.0]);
    assert_eq!(rt.state.selected, Some(inside));
    assert_near(position(&rt.state, inside), before);
    assert!(!rt.state.unsaved);
}

/// Selects the headline and renames it.
fn rename_headline(rt: &mut Runtime<Editor>) -> u32 {
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(rt, id);
    click(rt, at);
    enter(rt, "name", "Judul");
    id
}

fn answer(rt: &mut Runtime<Editor>, key: &str) {
    rt.click(key);
    settle(rt);
}

#[test]
fn closing_with_unsaved_edits_waits_for_an_answer() {
    let copy = Copy::new("closing");
    let mut rt = copy.open();
    rename_headline(&mut rt);

    assert_eq!(rt.request_close(), CloseResponse::Defer);
    settle(&mut rt);
    // Keys wait too: the edit is not undone behind the question.
    undo(&mut rt);
    assert!(rt.state.unsaved);
    answer(&mut rt, "cancel");
    assert_eq!(rt.take_shell_request(), None);

    assert_eq!(rt.request_close(), CloseResponse::Defer);
    settle(&mut rt);
    answer(&mut rt, "save");
    assert_eq!(rt.take_shell_request(), Some(Shell::Close));
    layer_id(&copy.open().state, "Judul");
}

#[test]
fn closing_an_unedited_document_does_not_ask() {
    let mut rt = opened();
    assert_eq!(rt.request_close(), CloseResponse::Close);
}

#[test]
fn enter_answers_nothing_and_escape_cancels() {
    let copy = Copy::new("keys");
    let mut rt = copy.open();
    let id = rename_headline(&mut rt);
    assert_eq!(rt.request_close(), CloseResponse::Defer);
    settle(&mut rt);
    // No answer has the focus, so a key pressed by habit gives nothing up.
    press(&mut rt, Key::Enter);
    assert!(rt.state.leaving.is_some());
    press(&mut rt, Key::Escape);
    assert!(rt.state.leaving.is_none());
    assert!(rt.state.unsaved);
    assert_eq!(rt.take_shell_request(), None);
    assert_eq!(layer(&rt.state, id).name, "Judul");
}

#[test]
fn quitting_with_unsaved_edits_quits_once_they_are_given_up() {
    let copy = Copy::new("quitting");
    let mut rt = copy.open();
    rename_headline(&mut rt);
    assert_eq!(rt.request_quit(QuitReason::User), QuitResponse::Defer);
    settle(&mut rt);
    answer(&mut rt, "discard");
    assert_eq!(rt.take_shell_request(), Some(Shell::Quit));
    assert_eq!(fs::read(copy.file()).unwrap(), fs::read(FIXTURE).unwrap());
}

#[test]
fn opening_over_unsaved_edits_asks_and_can_give_them_up() {
    let copy = Copy::new("opening");
    let other = copy.0.join("other.fig");
    fs::copy(FIXTURE, &other).unwrap();
    let mut rt = copy.open();
    let id = rename_headline(&mut rt);

    let at = rt.find("canvas");
    rt.drop_files(vec![other.clone()], at);
    settle(&mut rt);
    assert_eq!(rt.state.path, Some(copy.file()));
    assert_eq!(layer(&rt.state, id).name, "Judul");

    answer(&mut rt, "discard");
    assert_eq!(rt.state.path, Some(other));
    assert!(!rt.state.unsaved);
    assert_eq!(fs::read(copy.file()).unwrap(), fs::read(FIXTURE).unwrap());
}

#[test]
fn page_keys_change_pages_and_drop_the_selection() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    press(&mut rt, Key::PageDown);
    assert_eq!((rt.state.page, rt.state.selected), (1, None));
    press(&mut rt, Key::PageUp);
    assert_eq!(rt.state.page, 0);
}

#[test]
fn a_dropped_file_that_is_not_a_fig_leaves_the_document_open() {
    let mut rt = opened();
    let readme = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/README.md"));
    let at = rt.find("canvas");
    rt.drop_files(vec![readme], at);
    settle(&mut rt);
    assert!(rt.state.error.is_some());
    assert_eq!(rt.state.path, Some(PathBuf::from(FIXTURE)));
    assert!(rt.state.current_page().is_some());
}
