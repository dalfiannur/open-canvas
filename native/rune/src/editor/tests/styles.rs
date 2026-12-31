//! Following, editing, making, and deleting color and text styles through the panel.

use std::fs;

use open_pencil_native_model::{
    document::Document,
    paint::{Fill, Rgba},
    styles::{Style, StyleKind},
};

use super::*;

/// A window with the headline selected, which follows a text style.
fn with_headline() -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    reach(&mut rt, at);
    (rt, id)
}

fn style<'a>(editor: &'a Editor, name: &str) -> &'a Style {
    editor
        .document
        .as_ref()
        .unwrap()
        .styles()
        .find(|style| style.name == name)
        .unwrap()
}

fn color(editor: &Editor, id: u32) -> Option<Rgba> {
    match layer(editor, id).fills.first() {
        Some(&Fill::Solid(color)) => Some(color),
        _ => None,
    }
}

fn click_settled(rt: &mut Runtime<Editor>, key: &str) {
    rt.click(key);
    settle(rt);
}

#[test]
fn a_text_is_detached_from_its_style_and_given_it_back() {
    let (mut rt, id) = with_headline();
    let held = layer(&rt.state, id).styles.text.unwrap();
    assert!(rt.find("Font").is_none());
    click_settled(&mut rt, "Detach Typography style");
    assert_eq!(layer(&rt.state, id).styles.text, None);
    assert!(rt.find("Detach Typography style").is_none());
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).styles.text, Some(held));
}

#[test]
fn a_fill_follows_a_color_style_picked_and_a_color_of_its_own_leaves_it() {
    let (mut rt, id) = with_headline();
    let own = color(&rt.state, id);
    let green = style(&rt.state, "Green/600").guid;
    click_settled(&mut rt, "Fill styles");
    click_settled(&mut rt, &format!("pick-{green}"));
    assert_eq!(layer(&rt.state, id).styles.fill, Some(green));
    assert_ne!(color(&rt.state, id), own);
    assert!(rt.find("Fill-0").is_none());
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).styles.fill, None);
    assert_eq!(color(&rt.state, id), own);
}

#[test]
fn a_style_made_of_a_fill_is_edited_and_deleted_and_saved() {
    let folder = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("target/test-saves")
        .join(format!("styles-{}", std::process::id()));
    fs::create_dir_all(&folder).unwrap();
    let design = folder.join("design.fig");
    fs::copy(FIXTURE, &design).unwrap();
    let mut rt = app(Some(design.clone())).headless_runtime(WINDOW, Env::default());
    settle(&mut rt);
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    reach(&mut rt, at);
    let own = color(&rt.state, id).unwrap();

    click_settled(&mut rt, "Fill styles");
    click_settled(&mut rt, "New style");
    enter(&mut rt, "style-new-name", "Brand/Ink");
    let made = style(&rt.state, "Brand/Ink").guid;
    assert_eq!(layer(&rt.state, id).styles.fill, Some(made));
    assert_eq!(color(&rt.state, id), Some(own));

    // With nothing selected, the style is edited from the file's list.
    press(&mut rt, Key::Escape);
    rt.state.open_style(made);
    rt.invalidate();
    settle(&mut rt);
    enter(&mut rt, "style-name", "Brand/Accent");
    rt.state.edit_style(true, made, |style| {
        style.paints[0].fill = Fill::Solid(Rgba([1.0, 0.0, 0.0, 1.0]));
    });
    assert_eq!(style(&rt.state, "Brand/Accent").guid, made);
    assert_eq!(color(&rt.state, id), Some(Rgba([1.0, 0.0, 0.0, 1.0])));

    shortcut(&mut rt, 's', false);
    assert_eq!(rt.state.error, None);
    let mut read = Document::open(fs::read(&design).unwrap()).unwrap();
    read.load_page(0).unwrap();
    let saved = read.styles().find(|style| style.guid == made).unwrap();
    assert_eq!(saved.name, "Brand/Accent");
    assert_eq!(saved.kind, StyleKind::Paint);

    click_settled(&mut rt, "Delete style");
    assert!(
        rt.state
            .document
            .as_ref()
            .unwrap()
            .styles()
            .all(|style| style.guid != made)
    );
    assert_eq!(layer(&rt.state, id).styles.fill, None);
    assert_eq!(color(&rt.state, id), Some(Rgba([1.0, 0.0, 0.0, 1.0])));
    shortcut(&mut rt, 's', false);
    assert_eq!(rt.state.error, None);
    fs::remove_dir_all(&folder).unwrap();
}
