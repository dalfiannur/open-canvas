//! Moving layers to other parents, through a save and back.

use super::{removed::*, *};
use crate::remove::Refusal;

/// Where a layer's corner is on the first page.
fn on_page(document: &Document, id: u32) -> [f64; 2] {
    let (_, world) = document.pages[0].with_world(id).unwrap();
    [world.tx, world.ty]
}

fn parent_of(document: &Document, id: u32) -> Option<u32> {
    document.pages[0].parent_of(id).map(|parent| parent.id)
}

/// The layer's name and its parent's, which the file's reading has to agree on.
fn lineage(document: &Document) -> Vec<(String, Option<String>)> {
    all(&document.pages[0].layers)
        .iter()
        .map(|layer| {
            let parent = document.pages[0].parent_of(layer.id);
            (layer.name.clone(), parent.map(|parent| parent.name.clone()))
        })
        .collect()
}

fn near(a: [f64; 2], b: [f64; 2]) {
    assert!(
        (a[0] - b[0]).abs() < 1e-3 && (a[1] - b[1]).abs() < 1e-3,
        "{a:?} != {b:?}"
    );
}

/// The page's own frame, which holds its layers by hand.
fn board(document: &Document) -> u32 {
    let board = &document.pages[0].layers[0];
    assert!(board.stack.is_none() && !board.fits_children);
    board.id
}

/// A layer two deep that is outside instances and not alone in its parent.
fn nested(document: &Document) -> u32 {
    let board = &document.pages[0].layers[0];
    board
        .children
        .iter()
        .filter(|child| child.kind != "Instance" && child.children.len() > 1)
        .flat_map(|child| &child.children)
        .find(|layer| !layer.in_instance)
        .unwrap()
        .id
}

fn relocate(
    document: &mut Document,
    history: &mut History,
    id: u32,
    parent: Option<u32>,
    before: Option<u32>,
) {
    assert_eq!(document.movable(0, &[id], parent), Ok(()));
    assert!(history.relocate(&mut document.pages, 0, id, parent, before, &mut Doubled));
}

#[test]
fn a_layer_moved_to_another_parent_keeps_its_place_and_its_id() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (moved, board) = (nested(&document), board(&document));
    let was = (on_page(&document, moved), parent_of(&document, moved));

    relocate(&mut document, &mut history, moved, Some(board), None);
    near(on_page(&document, moved), was.0);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(lineage(&document), lineage(&read));
    // The same layer after the file was read again.
    assert_eq!(parent_of(&document, moved), Some(board));
    near(on_page(&document, moved), was.0);

    history.undo(&mut document.pages).unwrap();
    assert_eq!(parent_of(&document, moved), was.1);
    let back = saved(&mut document);
    same(&document, &back);
    assert_eq!(lineage(&back), lineage(&open(DESIGN)));
}

#[test]
fn layers_move_to_the_page_and_among_its_own() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let moved = nested(&document);
    let was = on_page(&document, moved);
    let bottom = document.pages[0].layers[0].id;

    // Onto the page, under everything.
    relocate(&mut document, &mut history, moved, None, Some(bottom));
    assert_eq!(document.pages[0].layers[0].id, moved);
    near(on_page(&document, moved), was);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(lineage(&document), lineage(&read));

    // And on top of the page.
    relocate(&mut document, &mut history, moved, None, None);
    assert_eq!(document.pages[0].layers.last().unwrap().id, moved);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(lineage(&document), lineage(&read));
}

#[test]
fn layers_restacked_on_the_page_are_saved_in_their_turns() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let moved = nested(&document);
    // Two layers of the page to trade turns.
    relocate(&mut document, &mut history, moved, None, None);
    saved(&mut document);
    let back = crate::history::Property::Order(0);
    assert!(history.set(&mut document.pages, 0, moved, &back, &mut Doubled));
    assert_eq!(document.pages[0].layers[0].id, moved);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(lineage(&document), lineage(&read));
}

#[test]
fn a_group_left_empty_goes_and_comes_back() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let group = pick(&document, |layer| {
        layer.fits_children && !layer.in_instance && layer.kind != "Instance"
    });
    let held: Vec<u32> = document.pages[0]
        .layer(group)
        .unwrap()
        .children
        .iter()
        .map(|child| child.id)
        .collect();
    let board = board(&document);

    for &id in &held {
        relocate(&mut document, &mut history, id, Some(board), None);
    }
    assert!(document.pages[0].layer(group).is_none());
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(lineage(&document), lineage(&read));

    // The last step undoes the move and brings back the group that went with it.
    history.undo(&mut document.pages).unwrap();
    assert_eq!(parent_of(&document, *held.last().unwrap()), Some(group));
    for _ in 1..held.len() {
        history.undo(&mut document.pages).unwrap();
    }
    let back = saved(&mut document);
    same(&document, &back);
    assert_eq!(lineage(&back), lineage(&open(DESIGN)));
}

#[test]
fn a_moved_layer_stays_when_its_old_parent_is_deleted_and_is_copied_with_its_new_one() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (moved, board) = (nested(&document), board(&document));
    let old = parent_of(&document, moved).unwrap();

    // Not saved in between: the file still has the layer under its old parent.
    relocate(&mut document, &mut history, moved, Some(board), None);
    assert_eq!(document.removable(0, old, &history), Ok(()));
    history.remove(&mut document.pages, 0, old, &mut Doubled);
    let read = saved(&mut document);
    same(&document, &read);
    assert!(document.pages[0].layer(moved).is_some());

    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    let back = saved(&mut document);
    same(&document, &back);
    assert_eq!(lineage(&back), lineage(&open(DESIGN)));

    // Moved into a container that is then copied, before a save.
    let into = parent_of(&document, moved).unwrap();
    let outer = parent_of(&document, into).unwrap();
    let extra = document.pages[0]
        .layer(outer)
        .unwrap()
        .children
        .iter()
        .find(|layer| layer.id != into && !layer.in_instance && layer.kind != "Instance")
        .unwrap()
        .id;
    relocate(&mut document, &mut history, extra, Some(into), None);
    let copy = document.duplicate(0, into).unwrap();
    assert_eq!(
        copy.children.len(),
        document.pages[0].layer(into).unwrap().children.len()
    );
    history.insert(&mut document.pages, 0, into, copy, &mut Doubled);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(lineage(&document), lineage(&read));
}

#[test]
fn an_instance_moves_with_what_it_shows() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let board = board(&document);
    let instance = pick(&document, |layer| {
        layer.kind == "Instance" && !layer.in_instance && !layer.children.is_empty()
    });
    let inner = document.pages[0].layer(instance).unwrap().children[0].id;
    let was = on_page(&document, inner);

    relocate(&mut document, &mut history, instance, None, None);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(lineage(&document), lineage(&read));
    // What it shows keeps its ids too.
    near(on_page(&document, inner), was);

    assert_eq!(
        document.movable(0, &[inner], Some(board)),
        Err(Refusal::InsideInstance)
    );
    assert_eq!(
        document.movable(0, &[board], Some(instance)),
        Err(Refusal::InsideInstance)
    );
}

#[test]
fn a_layer_is_not_put_into_itself_or_into_what_holds_no_layers() {
    let document = open(DESIGN);
    let board = board(&document);
    let child = nested(&document);
    let holder = parent_of(&document, child).unwrap();
    assert_eq!(
        document.movable(0, &[holder], Some(holder)),
        Err(Refusal::IntoItself)
    );
    assert_eq!(
        document.movable(0, &[board], Some(holder)),
        Err(Refusal::IntoItself)
    );
    let text = pick(&document, |layer| {
        layer.text.is_some() && !layer.in_instance
    });
    assert!(matches!(
        document.movable(0, &[holder], Some(text)),
        Err(Refusal::HoldsNothing(_))
    ));
}
