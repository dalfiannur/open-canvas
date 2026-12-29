//! Duplicating layers, through a save and back.

use super::{removed::*, *};

/// A layer the first page can copy that `wanted` picks.
fn copied(document: &mut Document, wanted: impl Fn(&Layer) -> bool) -> (u32, Layer) {
    let id = pick(document, |layer| !layer.in_instance && wanted(layer));
    let copy = document.duplicate(0, id).unwrap();
    (id, copy)
}

fn holds_an_instance(layer: &Layer) -> bool {
    !layer.children.is_empty() && all(&layer.children).iter().any(|inner| inner.in_instance)
}

#[test]
fn a_copy_is_saved_with_what_it_holds_and_its_unsaved_edits() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let edited = pick(&document, |layer| layer.name == HEADLINE);
    layer(&mut document, edited).opacity = 0.5;
    let (source, copy) = copied(&mut document, |layer| {
        holds_an_instance(layer) && all(&layer.children).iter().any(|c| c.name == HEADLINE)
    });
    let held = all(std::slice::from_ref(&copy)).len();
    let id = copy.id;
    assert!(history.insert(&mut document.pages, 0, source, copy, &mut Doubled));

    let read = saved(&mut document);
    assert_eq!(names(&read).len(), names(&open(DESIGN)).len() + held);
    same(&document, &read);
    let faded = all(&read.pages[0].layers)
        .into_iter()
        .filter(|layer| layer.name == HEADLINE && layer.opacity < 1.0)
        .count();
    assert_eq!(faded, 2);

    // Undone and saved, the copy is out of the file; done again, back under the same id.
    history.undo(&mut document.pages).unwrap();
    let without = saved(&mut document);
    assert_eq!(names(&without).len(), names(&open(DESIGN)).len());
    same(&document, &without);
    history.redo(&mut document.pages).unwrap();
    assert!(document.pages[0].layer(id).is_some());
    same(&saved(&mut document), &read);
}

#[test]
fn a_copy_undone_before_any_save_leaves_the_file_as_it_was() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (source, copy) = copied(&mut document, holds_an_instance);
    history.insert(&mut document.pages, 0, source, copy, &mut Doubled);
    history.undo(&mut document.pages).unwrap();
    same(&saved(&mut document), &open(DESIGN));
}

#[test]
fn a_copy_takes_edits_and_copies_of_its_own_and_can_be_deleted() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (source, copy) = copied(&mut document, holds_an_instance);
    let id = copy.id;
    history.insert(&mut document.pages, 0, source, copy, &mut Doubled);
    layer(&mut document, id).name = "Salinan uji".into();
    let again = document.duplicate(0, id).unwrap();
    let second = again.id;
    history.insert(&mut document.pages, 0, id, again, &mut Doubled);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(
        names(&read)
            .iter()
            .filter(|name| *name == "Salinan uji")
            .count(),
        2
    );

    assert!(document.removable(0, second, &history).is_ok());
    history.remove(&mut document.pages, 0, second, &mut Doubled);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(
        names(&read)
            .iter()
            .filter(|name| *name == "Salinan uji")
            .count(),
        1
    );
}

#[test]
fn a_layer_brought_back_after_a_save_is_copied_too() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (parent, gone) = container(&document, &history);
    history.remove(&mut document.pages, 0, gone, &mut Doubled);
    saved(&mut document);
    history.undo(&mut document.pages).unwrap();

    let copy = document.duplicate(0, parent).unwrap();
    history.insert(&mut document.pages, 0, parent, copy, &mut Doubled);
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn a_copy_in_a_component_that_has_instances_is_saved_and_shows_in_them() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (position, inside) = in_a_used_component(&mut document);
    let before = all(&document.pages[0].layers).len();

    let copy = document.duplicate(position, inside).unwrap();
    history.insert(&mut document.pages, position, inside, copy, &mut Doubled);
    let file = document.encode().unwrap();
    assert!(all(&open(&file).pages[0].layers).len() > before);
    // The window takes the file in, and the instances show the copy from then on.
    document.rebase(file).unwrap();
    assert!(all(&document.pages[0].layers).len() > before);
}
