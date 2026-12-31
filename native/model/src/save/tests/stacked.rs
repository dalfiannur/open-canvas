//! Giving, changing, and taking auto layout, through a save and back.

use super::{
    removed::{names, same, saved},
    *,
};
use crate::{
    autolayout::{Mode, inferred, mode_of, modes},
    history::Property,
    layout::{Across, Justify, Stack},
};

fn set(document: &mut Document, history: &mut History, id: u32, property: &Property) {
    assert!(history.set(&mut document.pages, 0, id, property, &mut Doubled));
}

fn stack(document: &Document, id: u32) -> Option<Stack> {
    document.pages[0]
        .layer(id)
        .unwrap()
        .stack
        .as_deref()
        .cloned()
}

#[test]
fn a_frame_takes_auto_layout_and_gives_it_back_after_saving() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = document.pages[0].layers[0].id;
    let frame = document.pages[0].layer(id).unwrap();
    assert!(frame.stack.is_none());
    assert!(document.stackable(0, id).is_ok());
    let found = inferred(frame);

    for (turn, &child) in found.order.iter().enumerate() {
        history.set(
            &mut document.pages,
            0,
            child,
            &Property::Order(turn),
            &mut Doubled,
        );
    }
    let added = Property::Stack(Some(found.stack.clone()));
    set(&mut document, &mut history, id, &added);
    let read = saved(&mut document);
    assert_eq!(stack(&read, id), stack(&document, id));
    assert_eq!(
        stack(&read, id).map(|stack| stack.gap),
        Some(found.stack.gap)
    );
    same(&document, &read);

    set(&mut document, &mut history, id, &Property::Stack(None));
    let read = saved(&mut document);
    assert_eq!(stack(&read, id), None);
    assert!(!read.pages[0].layer(id).unwrap().fits_children);
    same(&document, &read);

    while history.undo(&mut document.pages).is_some() {}
    let read = saved(&mut document);
    assert_eq!(stack(&read, id), None);
    same(&document, &read);
}

#[test]
fn the_settings_of_a_stack_of_the_file_change_and_change_back() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = pick(&document, |layer| {
        !layer.in_instance && layer.stack.is_some() && !layer.children.is_empty()
    });
    let held = stack(&document, id).unwrap();
    let changed = Stack {
        gap: held.gap + 7.0,
        line_gap: held.gap + 7.0,
        padding: [1.0, 2.0, 3.0, 4.0],
        justify: Justify::End,
        align: Across::Center,
        ..held.clone()
    };

    let property = Property::Stack(Some(Box::new(changed.clone())));
    set(&mut document, &mut history, id, &property);
    let read = saved(&mut document);
    assert_eq!(stack(&read, id), Some(changed));
    same(&document, &read);

    history.undo(&mut document.pages).unwrap();
    let read = saved(&mut document);
    assert_eq!(stack(&read, id), Some(held));
    same(&document, &read);
}

#[test]
fn layers_are_wrapped_in_a_new_stack_where_they_stand_and_unwrapped_by_one_undo() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let frame = &document.pages[0].layers[0];
    // Two layers of the frame that lie apart, so that stacking moves neither.
    let ids = ["Stepper", "_datepicker"].map(|name| {
        let found = frame.children.iter().find(|child| child.name == name);
        found.unwrap().id
    });
    let before = names(&document);
    let corner = |document: &Document| {
        let areas = ids.map(|id| crate::snap::area_of(&document.pages[0], id).unwrap());
        crate::snap::around(areas).unwrap()[0]
    };
    let was = corner(&document);

    let wrapper = history
        .wrap_in_stack(&mut document, 0, &ids, &mut Doubled)
        .unwrap();
    let page = &document.pages[0];
    let made = page.layer(wrapper).unwrap();
    assert!(made.stack.is_some() && made.fills.is_empty());
    assert_eq!(made.children.len(), 2);
    for (now, was) in corner(&document).into_iter().zip(was) {
        assert!((now - was).abs() < 1.0, "{now} != {was}");
    }
    let read = saved(&mut document);
    same(&document, &read);

    history.undo(&mut document.pages).unwrap();
    assert!(history.undo(&mut document.pages).is_none());
    assert_eq!(names(&document), before);
    let read = saved(&mut document);
    same(&document, &read);
}

/// Two layers of the design's frame wrapped in a row, and the row and the first of them.
fn wrapped(document: &mut Document, history: &mut History) -> (u32, u32) {
    let frame = &document.pages[0].layers[0];
    let ids = ["Stepper", "_datepicker"].map(|name| {
        let found = frame.children.iter().find(|child| child.name == name);
        found.unwrap().id
    });
    let row = history
        .wrap_in_stack(document, 0, &ids, &mut Doubled)
        .unwrap();
    let first = document.pages[0].layer(row).unwrap().children[0].id;
    (row, first)
}

fn size(document: &Document, id: u32) -> [f64; 2] {
    document.pages[0].layer(id).unwrap().size
}

#[test]
fn a_child_fills_keeps_to_a_most_and_leaves_the_flow_through_saves() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (row, first) = wrapped(&mut document, &mut history);
    // A layer moved into the row is read back under another id, so it is found by its place.
    let name = document.pages[0].layer(row).unwrap().name.clone();
    let again = |read: &Document| {
        let layers = all(&read.pages[0].layers);
        let row = layers.into_iter().find(|layer| layer.name == name);
        row.unwrap().children[0].id
    };
    saved(&mut document);
    let held = size(&document, first);
    let tall = size(&document, row)[1];
    // The first of them stacks its own, so it can hug as well as fill.
    let all = [Mode::Fixed, Mode::Hug, Mode::Fill];
    assert_eq!(modes(&document.pages[0], first), all);
    assert_eq!(modes(&document.pages[0], row), [Mode::Fixed, Mode::Hug]);
    assert_eq!(mode_of(&document.pages[0], row, 1), Mode::Hug);

    // Filling a side its frame hugs keeps the frame's size there.
    let filled = history.set_mode(&mut document.pages, 0, first, 1, Mode::Fill, &mut Doubled);
    assert!(filled);
    assert_eq!(mode_of(&document.pages[0], first, 1), Mode::Fill);
    assert_eq!(mode_of(&document.pages[0], row, 1), Mode::Fixed);
    assert!((size(&document, first)[1] - tall).abs() < 0.5);
    let read = saved(&mut document);
    assert_eq!(mode_of(&read.pages[0], again(&read), 1), Mode::Fill);
    same(&document, &read);

    let limits = Property::Limits {
        min: [None, None],
        max: [Some(120.0), None],
    };
    set(&mut document, &mut history, first, &limits);
    assert!((size(&document, first)[0] - 120.0).abs() < 1e-9);
    let read = saved(&mut document);
    assert_eq!(
        read.pages[0].layer(again(&read)).unwrap().place.max,
        [Some(120.0), None]
    );
    same(&document, &read);

    set(
        &mut document,
        &mut history,
        first,
        &Property::Absolute(true),
    );
    assert_eq!(modes(&document.pages[0], first), [Mode::Fixed, Mode::Hug]);
    let read = saved(&mut document);
    assert!(read.pages[0].layer(again(&read)).unwrap().place.absolute);
    same(&document, &read);

    for _ in 0..3 {
        history.undo(&mut document.pages).unwrap();
    }
    assert_eq!(size(&document, first), held);
    assert_eq!(mode_of(&document.pages[0], row, 1), Mode::Hug);
    let read = saved(&mut document);
    same(&document, &read);
}
