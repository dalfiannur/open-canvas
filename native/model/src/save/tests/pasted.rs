//! Copying and pasting layers, through a save and back.

use super::{removed::*, *};
use crate::{clipboard::Clip, layout::Direction, remove::Refusal};

fn lineage(document: &Document, page: usize) -> Vec<(String, Option<String>)> {
    let page = &document.pages[page];
    all(&page.layers)
        .iter()
        .map(|layer| {
            let parent = page.parent_of(layer.id);
            (layer.name.clone(), parent.map(|parent| parent.name.clone()))
        })
        .collect()
}

/// Pastes on top of `parent`, and returns the new layers.
fn paste(
    document: &mut Document,
    history: &mut History,
    page: usize,
    clip: &Clip,
    parent: Option<u32>,
    shift: [f64; 2],
) -> Vec<u32> {
    let layers = document.paste(page, clip, parent, shift, history).unwrap();
    let mark = history.mark();
    let ids = layers
        .into_iter()
        .map(|layer| {
            let id = layer.id;
            assert!(history.append(&mut document.pages, page, parent, layer, &mut Doubled));
            id
        })
        .collect();
    history.join(mark, false);
    ids
}

fn corner(document: &Document, page: usize, id: u32) -> [f64; 2] {
    let (_, world) = document.pages[page].with_world(id).unwrap();
    [world.tx, world.ty]
}

#[test]
fn what_is_pasted_is_what_was_copied_whatever_became_of_it() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    // A container with instances, edited but not saved.
    let title = pick(&document, |layer| layer.name == "Title + Description");
    let headline = pick(&document, |layer| layer.name == HEADLINE);
    layer(&mut document, headline).opacity = 0.5;
    let at = corner(&document, 0, title);
    let held = all(std::slice::from_ref(
        document.pages[0].layer(title).unwrap(),
    ))
    .len();
    let clip = document.copy(0, &[title]).unwrap();
    assert_eq!(clip.len(), 1);

    layer(&mut document, headline).opacity = 0.8;
    history.remove(&mut document.pages, 0, title, &mut Doubled);
    saved(&mut document);

    let before = all(&document.pages[0].layers).len();
    let made = paste(&mut document, &mut history, 0, &clip, None, [500.0, 20.0]);
    assert_eq!(all(&document.pages[0].layers).len(), before + held);
    assert_eq!(corner(&document, 0, made[0]), [at[0] + 500.0, at[1] + 20.0]);
    let faded = all(std::slice::from_ref(
        document.pages[0].layer(made[0]).unwrap(),
    ))
    .into_iter()
    .find(|layer| layer.name == HEADLINE)
    .unwrap()
    .opacity;
    assert!((faded - 0.5).abs() < 1e-6, "{faded}");
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(lineage(&document, 0), lineage(&read, 0));

    // A second paste is another copy, and undo takes one back.
    let again = paste(&mut document, &mut history, 0, &clip, None, [0.0, 0.0]);
    assert_ne!(again[0], made[0]);
    history.undo(&mut document.pages).unwrap();
    assert!(document.pages[0].layer(again[0]).is_none());
    assert!(document.pages[0].layer(made[0]).is_some());
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn layers_are_pasted_on_another_page() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    document.load_page(1).unwrap();
    let board = document.pages[0].layers[0].id;
    let held: Vec<u32> = document.pages[0]
        .layer(board)
        .unwrap()
        .children
        .iter()
        .take(2)
        .map(|layer| layer.id)
        .collect();
    let clip = document.copy(0, &held).unwrap();
    let there = all(&document.pages[1].layers).len();

    let made = paste(&mut document, &mut history, 1, &clip, None, [0.0, 0.0]);
    let top: Vec<u32> = document.pages[1]
        .layers
        .iter()
        .map(|layer| layer.id)
        .collect();
    assert_eq!(top[top.len() - 2..], made);
    let file = document.encode().unwrap();
    let mut read = open(&file);
    read.load_page(1).unwrap();
    assert!(all(&read.pages[1].layers).len() > there);
    assert_eq!(lineage(&document, 1), lineage(&read, 1));
}

#[test]
fn what_is_pasted_into_a_stack_takes_a_turn_in_it() {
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
    let first = document.pages[0].layer(column).unwrap().children[0].id;
    let clip = document.copy(0, &[first]).unwrap();

    let made = paste(
        &mut document,
        &mut history,
        0,
        &clip,
        Some(column),
        [0.0, 0.0],
    );
    let last = document.pages[0]
        .layer(column)
        .unwrap()
        .children
        .last()
        .unwrap();
    assert_eq!(last.id, made[0]);
    // Under the others, not where it was copied from.
    assert!(corner(&document, 0, made[0])[1] > corner(&document, 0, first)[1]);
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn what_cannot_be_copied_or_pasted_is_refused() {
    let mut document = open(DESIGN);
    let history = History::default();
    let instance = pick(&document, |layer| {
        layer.kind == "Instance" && !layer.in_instance && !layer.children.is_empty()
    });
    let inner = document.pages[0].layer(instance).unwrap().children[0].id;
    assert_eq!(
        document.copy(0, &[inner]).err(),
        Some(Refusal::InsideInstance)
    );
    let text = pick(&document, |layer| {
        layer.text.is_some() && !layer.in_instance
    });
    let clip = document.copy(0, &[text]).unwrap();
    assert_eq!(
        document
            .paste(0, &clip, Some(instance), [0.0; 2], &history)
            .err(),
        Some(Refusal::InsideInstance)
    );
    assert!(matches!(
        document
            .paste(0, &clip, Some(text), [0.0; 2], &history)
            .err(),
        Some(Refusal::HoldsNothing(_))
    ));
}
