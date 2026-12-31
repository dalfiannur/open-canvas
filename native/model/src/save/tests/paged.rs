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

/// The names of the pages as a file lists them.
fn filed(document: &mut Document) -> Vec<String> {
    let read = saved(document);
    names(&read).into_iter().map(str::to_owned).collect()
}

#[test]
fn pages_are_put_in_another_order_and_back() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let second = add(&mut document, &mut history);
    let third = add(&mut document, &mut history);
    assert_eq!(filed(&mut document), ["Page 1", "Page 2", "Page 3"]);

    let first = document.page_order()[0];
    let moves = document.page_moves(third, Some(first));
    assert!(history.order_pages(&mut document.pages, moves));
    assert_eq!(document.page_order(), [third, first, second]);
    assert_eq!(filed(&mut document), ["Page 3", "Page 1", "Page 2"]);
    // Where it stands, nothing moves.
    assert!(document.page_moves(third, Some(first)).is_empty());

    // To the end, and every move taken back, one step each.
    let moves = document.page_moves(third, None);
    assert!(history.order_pages(&mut document.pages, moves));
    assert_eq!(filed(&mut document), ["Page 1", "Page 2", "Page 3"]);
    history.undo(&mut document.pages).unwrap();
    assert_eq!(filed(&mut document), ["Page 3", "Page 1", "Page 2"]);
    history.undo(&mut document.pages).unwrap();
    assert_eq!(filed(&mut document), ["Page 1", "Page 2", "Page 3"]);
    history.redo(&mut document.pages).unwrap();
    assert_eq!(filed(&mut document), ["Page 3", "Page 1", "Page 2"]);
}

#[test]
fn a_copied_page_has_components_of_its_own_which_its_instances_place() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let page = add(&mut document, &mut history);
    let frame = document
        .create(
            page,
            None,
            NewLayer::Frame,
            [0.0, 0.0],
            None,
            &mut Unmeasured,
        )
        .unwrap();
    let main = frame.id;
    assert!(history.append(&mut document.pages, page, None, frame, &mut Unmeasured));
    let shape = document
        .create(
            page,
            Some(main),
            NewLayer::Rectangle,
            [10.0, 10.0],
            None,
            &mut Unmeasured,
        )
        .unwrap();
    assert!(history.append(
        &mut document.pages,
        page,
        Some(main),
        shape,
        &mut Unmeasured
    ));
    assert!(history.make_component(&mut document.pages, page, main));
    document.propagate().unwrap();
    let guid = document.pages[page].layer(main).unwrap().guid;
    let placed = document
        .instantiate(page, guid, None, [200.0, 0.0], &history)
        .unwrap();
    let instance = placed.id;
    assert!(history.append(&mut document.pages, page, None, placed, &mut Unmeasured));
    let inside = document.pages[page].layer(instance).unwrap().children[0].id;
    history.seal();
    assert!(history.set(
        &mut document.pages,
        page,
        inside,
        &Property::Opacity(0.5),
        &mut Unmeasured
    ));

    let copy = document.duplicate_page(page).unwrap();
    history.add_page(copy);
    assert_eq!(
        document.page_order().last(),
        Some(&copy),
        "after the page it copies"
    );
    document.load_page(copy).unwrap();
    let [copied, placed] = [0, 1].map(|at| document.pages[copy].layers[at].clone());
    assert_eq!(copied.kind, "Symbol");
    assert_ne!(copied.guid, guid);
    // The instance places the copy, and keeps what it said of the layer inside.
    assert_eq!(placed.component, Some(copied.guid));
    assert_eq!(placed.children[0].opacity, 0.5);

    let mut read = saved(&mut document);
    assert_eq!(names(&read), ["Page 1", "Page 2", "Copy of Page 2"]);
    let at = read.page_order()[2];
    read.load_page(at).unwrap();
    assert_eq!(read.pages[at].layers[1].component, Some(copied.guid));
    assert_eq!(read.pages[at].layers[1].children[0].opacity, 0.5);

    // Taken back and made again, across saves.
    history.undo(&mut document.pages).unwrap();
    assert_eq!(filed(&mut document), ["Page 1", "Page 2"]);
    history.redo(&mut document.pages).unwrap();
    assert_eq!(filed(&mut document), ["Page 1", "Page 2", "Copy of Page 2"]);
}

#[test]
fn a_whole_design_page_is_copied_looking_as_it_does() {
    let mut document = open(DESIGN);
    let copy = document.duplicate_page(0).unwrap();
    document.load_page(copy).unwrap();
    let [was, now] = [0, copy].map(|page| all(&document.pages[page].layers));
    assert_eq!(was.len(), now.len());
    for (was, now) in was.iter().zip(now) {
        assert_eq!(differences(now, was), [], "{}", was.name);
    }
}

#[test]
fn an_empty_page_is_saved_and_read_back_empty() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let added = add(&mut document, &mut history);
    let mut read = saved(&mut document);
    assert_eq!(names(&read), ["Page 1", "Page 2"]);
    assert!(document.pages[added].layers.is_empty());
    let at = read.page_order()[1];
    read.load_page(at).unwrap();
    assert!(read.pages[at].layers.is_empty());
    // And saved again, as the file it now is.
    assert_eq!(names(&saved(&mut document)), ["Page 1", "Page 2"]);
}
