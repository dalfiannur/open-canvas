//! Grouping and ungrouping layers, through a save and back.

use super::{removed::*, *};
use crate::{layout::Direction, remove::Refusal};

fn lineage(document: &Document) -> Vec<(String, Option<String>)> {
    all(&document.pages[0].layers)
        .iter()
        .map(|layer| {
            let parent = document.pages[0].parent_of(layer.id);
            (layer.name.clone(), parent.map(|parent| parent.name.clone()))
        })
        .collect()
}

fn parent_of(document: &Document, id: u32) -> Option<u32> {
    document.pages[0].parent_of(id).map(|parent| parent.id)
}

fn children(document: &Document, id: u32) -> Vec<u32> {
    let layer = document.pages[0].layer(id).unwrap();
    layer.children.iter().map(|child| child.id).collect()
}

fn on_page(document: &Document, ids: &[u32]) -> Vec<[f64; 2]> {
    ids.iter()
        .map(|&id| {
            let (_, world) = document.pages[0].with_world(id).unwrap();
            [world.tx, world.ty]
        })
        .collect()
}

fn near(a: &[[f64; 2]], b: &[[f64; 2]]) {
    for (a, b) in a.iter().zip(b) {
        assert!(
            (a[0] - b[0]).abs() < 1e-2 && (a[1] - b[1]).abs() < 1e-2,
            "{a:?} != {b:?}"
        );
    }
}

/// Saves, and checks that the file reads back as the document shows it.
fn kept(document: &mut Document) -> Document {
    let read = saved(document);
    same(document, &read);
    assert_eq!(lineage(document), lineage(&read));
    read
}

fn group(document: &mut Document, history: &mut History, ids: &[u32]) -> u32 {
    let grouping = document.group(0, ids).unwrap();
    let id = grouping.id();
    assert!(history.group(&mut document.pages, 0, grouping, &mut Doubled));
    id
}

#[test]
fn layers_are_grouped_where_they_stand_and_ungrouped_again() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let board = document.pages[0].layers[0].id;
    let held = children(&document, board);
    // The two at the bottom, taken in the order the page has them.
    let (first, second) = (held[0], held[1]);
    let at = on_page(&document, &[first, second]);

    let made = group(&mut document, &mut history, &[second, first]);
    let layer = document.pages[0].layer(made).unwrap();
    assert!(layer.fits_children && layer.fills.is_empty() && !layer.clips);
    assert!(layer.name.starts_with("Group "), "{}", layer.name);
    assert_eq!(children(&document, made), [first, second]);
    assert_eq!(children(&document, board)[0], made);
    near(&on_page(&document, &[first, second]), &at);
    let grouped = kept(&mut document);

    history.undo(&mut document.pages).unwrap();
    assert_eq!(children(&document, board), held);
    let back = kept(&mut document);
    assert_eq!(lineage(&back), lineage(&open(DESIGN)));
    history.redo(&mut document.pages).unwrap();
    same(&kept(&mut document), &grouped);

    // Ungrouped, they are where they were.
    assert_eq!(document.ungroupable(0, made), Ok(()));
    let freed = history.ungroup(&mut document.pages, 0, made, &mut Doubled);
    assert_eq!(freed, [first, second]);
    assert_eq!(children(&document, board), held);
    near(&on_page(&document, &[first, second]), &at);
    assert_eq!(lineage(&kept(&mut document)), lineage(&open(DESIGN)));
    history.undo(&mut document.pages).unwrap();
    assert_eq!(children(&document, made), [first, second]);
    same(&kept(&mut document), &grouped);
}

#[test]
fn layers_of_different_parents_gather_by_the_topmost_and_empty_groups_go() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let board = document.pages[0].layers[0].id;
    let old = pick(&document, |layer| {
        layer.fits_children && !layer.in_instance && layer.kind != "Instance"
    });
    let inner = children(&document, old);
    let top = *children(&document, board).last().unwrap();
    let ids: Vec<u32> = inner.iter().copied().chain([top]).collect();
    let at = on_page(&document, &ids);

    let made = group(&mut document, &mut history, &ids);
    assert_eq!(parent_of(&document, made), Some(board));
    assert_eq!(*children(&document, board).last().unwrap(), made);
    assert!(document.pages[0].layer(old).is_none());
    near(&on_page(&document, &ids), &at);
    kept(&mut document);

    history.undo(&mut document.pages).unwrap();
    assert_eq!(children(&document, old), inner);
    assert_eq!(lineage(&kept(&mut document)), lineage(&open(DESIGN)));
}

#[test]
fn a_group_in_auto_layout_takes_the_turn_of_what_it_holds() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let column = pick(&document, |layer| {
        !layer.in_instance
            && layer.children.len() > 2
            && layer
                .stack
                .as_ref()
                .is_some_and(|stack| stack.direction == Direction::Vertical)
    });
    let held = children(&document, column);
    let at = on_page(&document, &held);

    let made = group(&mut document, &mut history, &held[..2]);
    assert_eq!(children(&document, column)[0], made);
    assert_eq!(children(&document, column).len(), held.len() - 1);
    // Nothing moves: the group takes the room of the two and the gap between them.
    near(&on_page(&document, &held), &at);
    kept(&mut document);

    history.ungroup(&mut document.pages, 0, made, &mut Doubled);
    assert_eq!(children(&document, column), held);
    near(&on_page(&document, &held), &at);
    kept(&mut document);
}

#[test]
fn only_what_holds_layers_is_ungrouped_and_instances_are_left_as_they_are() {
    let mut document = open(DESIGN);
    let text = pick(&document, |layer| {
        layer.text.is_some() && !layer.in_instance
    });
    assert!(matches!(
        document.ungroupable(0, text),
        Err(Refusal::NotGrouped(_))
    ));
    let instance = pick(&document, |layer| {
        layer.kind == "Instance" && !layer.in_instance && !layer.children.is_empty()
    });
    assert!(matches!(
        document.ungroupable(0, instance),
        Err(Refusal::NotGrouped(_))
    ));
    let inner = children(&document, instance)[0];
    assert_eq!(
        document.group(0, &[inner]).err(),
        Some(Refusal::InsideInstance)
    );
}
