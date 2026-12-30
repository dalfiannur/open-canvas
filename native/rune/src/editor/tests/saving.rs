//! Saving, and what asks before unsaved edits are left behind.

use super::*;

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
    reach(&mut rt, at);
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
    reach(&mut rt, at);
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
    commanding(&mut rt, |rt| drag(rt, at, [40.0, 20.0]));
    assert_eq!(rt.state.selected(), Some(inside));
    assert_near(position(&rt.state, inside), before);
    assert!(!rt.state.unsaved);
}

/// Selects the headline and renames it.
fn rename_headline(rt: &mut Runtime<Editor>) -> u32 {
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(rt, id);
    reach(rt, at);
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
