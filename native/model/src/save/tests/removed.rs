//! Deleting layers, through a save and back.

use super::*;
use crate::remove::Refusal;

/// The names of the first page's layers, outermost first.
pub(super) fn names(document: &Document) -> Vec<String> {
    all(&document.pages[0].layers)
        .into_iter()
        .map(|layer| layer.name.clone())
        .collect()
}

/// A frame or group with layers of its own, in another, outside instances, that may be deleted.
pub(super) fn container(document: &Document, history: &History) -> (u32, u32) {
    let page = &document.pages[0];
    all(&page.layers)
        .into_iter()
        .find_map(|parent| {
            let child = parent.children.iter().find(|child| {
                !child.in_instance
                    && child.children.len() > 1
                    && child.children.iter().all(|inner| !inner.in_instance)
                    && document.removable(0, child.id, history).is_ok()
            })?;
            (parent.children.len() > 1).then_some((parent.id, child.id))
        })
        .unwrap()
}

pub(super) fn saved(document: &mut Document) -> Document {
    let file = document.encode().unwrap();
    let read = open(&file);
    document.rebase(file).unwrap();
    read
}

pub(super) fn same(a: &Document, b: &Document) {
    assert_eq!(names(a), names(b));
    assert_eq!(differing(a, b), Vec::<u32>::new());
}

#[test]
fn a_deleted_layer_leaves_the_file_and_an_undo_after_saving_brings_it_back() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (_, gone) = container(&document, &history);
    let held = all(std::slice::from_ref(document.pages[0].layer(gone).unwrap())).len();

    assert!(history.remove(&mut document.pages, 0, gone, &mut Doubled));
    let read = saved(&mut document);
    assert_eq!(names(&read).len(), names(&open(DESIGN)).len() - held);
    same(&document, &read);

    history.undo(&mut document.pages).unwrap();
    same(&saved(&mut document), &open(DESIGN));
    // And gone again.
    history.redo(&mut document.pages).unwrap();
    same(&saved(&mut document), &read);
}

#[test]
fn a_layer_and_then_what_held_it_come_back_in_one_save() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (_, outer) = container(&document, &history);
    let inner = document.pages[0].layer(outer).unwrap().children[0].id;

    history.remove(&mut document.pages, 0, inner, &mut Doubled);
    saved(&mut document);
    history.remove(&mut document.pages, 0, outer, &mut Doubled);
    saved(&mut document);
    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    same(&saved(&mut document), &open(DESIGN));
}

#[test]
fn what_an_instance_holds_and_a_component_in_use_stay() {
    let mut document = open(DESIGN);
    let history = History::default();
    let inside = pick(&document, |layer| layer.in_instance);
    assert_eq!(
        document.removable(0, inside, &history),
        Err(Refusal::InsideInstance)
    );
    let used = (1..document.pages.len()).find_map(|position| {
        document.load_page(position).unwrap();
        all(&document.pages[position].layers)
            .into_iter()
            .find_map(
                |layer| match document.removable(position, layer.id, &history) {
                    Err(Refusal::ComponentInUse(name)) => Some(name),
                    _ => None,
                },
            )
    });
    assert!(used.is_some());
}

/// A page with a component that has instances, and a layer it holds.
pub(super) fn in_a_used_component(document: &mut Document) -> (usize, u32) {
    let history = History::default();
    (1..document.pages.len())
        .find_map(|position| {
            document.load_page(position).unwrap();
            let used = all(&document.pages[position].layers)
                .into_iter()
                .find(|layer| {
                    !layer.in_instance
                        && layer.kind == "Symbol"
                        && !layer.children.is_empty()
                        && matches!(
                            document.removable(position, layer.id, &history),
                            Err(Refusal::ComponentInUse(_))
                        )
                })?;
            Some((position, used.children[0].id))
        })
        .unwrap()
}

#[test]
fn a_deletion_in_a_component_with_instances_is_undone_after_saving() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (position, inside) = in_a_used_component(&mut document);
    let before = all(&document.pages[0].layers).len();

    history.remove(&mut document.pages, position, inside, &mut Doubled);
    saved(&mut document);
    assert!(all(&document.pages[0].layers).len() < before);
    history.undo(&mut document.pages).unwrap();
    saved(&mut document);
    assert_eq!(all(&document.pages[0].layers).len(), before);
}

#[test]
fn a_layer_comes_back_without_the_frame_it_was_deleted_in() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let inner = pick(&document, |layer| layer.name == HEADLINE);
    let frame = history
        .wrap(&mut document, 0, &[inner], &mut Doubled)
        .unwrap();
    saved(&mut document);
    assert!(history.remove(&mut document.pages, 0, frame, &mut Doubled));
    saved(&mut document);
    // The frame back with its layer, and then the layer out of it again: nothing saved between
    // the two, so the layer returns without the frame.
    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    same(&saved(&mut document), &open(DESIGN));
}
