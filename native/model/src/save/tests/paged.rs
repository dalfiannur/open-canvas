//! Pages added, renamed, painted, and deleted, through a save and back.

use super::{removed::same, *};
use crate::{layout::Unmeasured, remove::Refusal};

fn saved(document: &mut Document) -> Document {
    let file = document.encode().unwrap();
    let read = Document::open(file.clone()).unwrap();
    document.rebase(file).unwrap();
    read
}

fn names(document: &Document) -> Vec<&str> {
    document
        .pages
        .iter()
        .filter(|page| !page.internal && !page.removed)
        .map(|page| page.name.as_str())
        .collect()
}

fn add(document: &mut Document, history: &mut History) -> usize {
    let page = document.add_page().unwrap();
    history.add_page(page);
    page
}

/// Puts a rectangle on a page.
fn draw(document: &mut Document, history: &mut History, page: usize) {
    let layer = document
        .create(
            page,
            None,
            NewLayer::Rectangle,
            [0.0, 0.0],
            None,
            &mut Unmeasured,
        )
        .unwrap();
    assert!(history.append(&mut document.pages, page, None, layer, &mut Unmeasured));
}

#[test]
fn a_page_is_added_named_painted_and_taken_back() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let first = document.pages[0].background.unwrap();
    let added = add(&mut document, &mut history);
    assert_eq!(names(&document), ["Page 1", "Page 2"]);
    assert_eq!(document.pages[added].background, Some(first));
    draw(&mut document, &mut history, added);
    let color = Property::PageColor(Some(Rgba([1.0, 0.5, 0.0, 1.0])));
    assert!(history.set_page(&mut document.pages, added, &color));
    history.seal();
    let name = Property::PageName("Icons".into());
    assert!(history.set_page(&mut document.pages, added, &name));
    history.seal();

    let mut read = saved(&mut document);
    assert_eq!(names(&read), ["Page 1", "Icons"]);
    let at = read
        .pages
        .iter()
        .position(|page| page.name == "Icons")
        .unwrap();
    assert_eq!(read.pages[at].background.unwrap().0, [1.0, 0.5, 0.0, 1.0]);
    read.load_page(at).unwrap();
    assert_eq!(read.pages[at].layers.len(), 1);

    // All the way back, after the save.
    while history.undo(&mut document.pages).is_some() {}
    assert!(document.pages[added].removed);
    let read = saved(&mut document);
    assert_eq!(names(&read), ["Page 1"]);
    // And forth again.
    while history.redo(&mut document.pages).is_some() {}
    let read = saved(&mut document);
    assert_eq!(names(&read), ["Page 1", "Icons"]);
}

#[test]
fn a_deleted_page_leaves_the_file_with_its_layers_until_an_undo() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let added = add(&mut document, &mut history);
    draw(&mut document, &mut history, added);
    document.removable_page(0, &history).unwrap();
    assert!(history.set_page(&mut document.pages, 0, &Property::PageRemoved(true)));
    assert_eq!(
        document.removable_page(added, &history),
        Err(Refusal::LastPage)
    );
    let mut read = saved(&mut document);
    assert_eq!(names(&read), ["Page 2"]);
    assert!(read.encode().is_ok());

    history.undo(&mut document.pages).unwrap();
    let read = saved(&mut document);
    assert_eq!(names(&read), ["Page 1", "Page 2"]);
    let mut read = read;
    read.load_page(0).unwrap();
    same(&document, &read);
}

#[test]
fn a_page_whose_component_is_placed_elsewhere_stays() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let added = add(&mut document, &mut history);
    let frame = document
        .create(
            added,
            None,
            NewLayer::Frame,
            [0.0, 0.0],
            None,
            &mut Unmeasured,
        )
        .unwrap();
    let id = frame.id;
    assert!(history.append(&mut document.pages, added, None, frame, &mut Unmeasured));
    assert!(history.make_component(&mut document.pages, added, id));
    document.propagate().unwrap();
    let guid = document.pages[added].layer(id).unwrap().guid;
    let placed = document
        .instantiate(0, guid, None, [0.0, 0.0], &history)
        .unwrap();
    assert!(history.append(&mut document.pages, 0, None, placed, &mut Unmeasured));
    assert!(matches!(
        document.removable_page(added, &history),
        Err(Refusal::ComponentInUse(_))
    ));
}
