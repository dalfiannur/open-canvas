//! Making layers, through a save and back.

use super::{removed::*, *};
use crate::{create::NewLayer, document::Page, layout::Direction, text::Font};

/// Makes a layer and puts it in the first page.
fn make(
    document: &mut Document,
    history: &mut History,
    parent: Option<u32>,
    kind: NewLayer,
    size: Option<[f64; 2]>,
) -> u32 {
    let layer = document
        .create(0, parent, kind, [12.0, 34.0], size, &mut Doubled)
        .unwrap();
    let id = layer.id;
    assert!(history.append(&mut document.pages, 0, parent, layer, &mut Doubled));
    id
}

/// A text's font, its size, and the sides it takes from its characters.
type Set = (Font, f32, bool, bool);

/// What a layer is, which `differing` does not compare.
fn drawn(page: &Page, id: u32) -> (String, Shape, bool, Option<Set>) {
    let layer = page.layer(id).unwrap();
    let text = layer.text.as_ref().map(|text| {
        (
            text.font.clone(),
            text.size,
            text.auto_width,
            text.auto_height,
        )
    });
    (layer.kind.clone(), layer.shape, layer.clips, text)
}

#[test]
fn new_layers_of_every_kind_are_saved_as_they_were_made() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let frame = make(&mut document, &mut history, None, NewLayer::Frame, None);
    let made = [
        frame,
        make(
            &mut document,
            &mut history,
            Some(frame),
            NewLayer::Rectangle,
            Some([60.0, 40.0]),
        ),
        make(
            &mut document,
            &mut history,
            Some(frame),
            NewLayer::Ellipse,
            None,
        ),
        make(
            &mut document,
            &mut history,
            Some(frame),
            NewLayer::Text,
            None,
        ),
        make(
            &mut document,
            &mut history,
            None,
            NewLayer::Text,
            Some([80.0, 30.0]),
        ),
    ];
    // Into a stack, which lays it out.
    let stack = pick(&document, |layer| {
        !layer.in_instance
            && layer.kind != "Instance"
            && layer
                .stack
                .as_ref()
                .is_some_and(|stack| stack.direction != Direction::Grid)
    });
    let stacked = make(
        &mut document,
        &mut history,
        Some(stack),
        NewLayer::Rectangle,
        None,
    );

    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(names(&read).len(), names(&open(DESIGN)).len() + 6);
    // The file gives the layers ids in the order it reads them, which `same` has matched.
    let ids = |document: &Document| {
        all(&document.pages[0].layers)
            .iter()
            .map(|layer| layer.id)
            .collect::<Vec<_>>()
    };
    let (held, filed) = (ids(&document), ids(&read));
    for id in made.into_iter().chain([stacked]) {
        let at = held.iter().position(|&held| held == id).unwrap();
        assert_eq!(
            drawn(&read.pages[0], filed[at]),
            drawn(&document.pages[0], id)
        );
    }

    // Undone after a save they leave the file, and done again they come back, with what was
    // made in them.
    for _ in 0..6 {
        history.undo(&mut document.pages).unwrap();
    }
    same(&saved(&mut document), &open(DESIGN));
    for _ in 0..6 {
        history.redo(&mut document.pages).unwrap();
    }
    same(&saved(&mut document), &read);
}

#[test]
fn a_layer_is_made_in_a_frame_an_undo_brought_back_and_none_in_an_instance() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let frame = make(&mut document, &mut history, None, NewLayer::Frame, None);
    saved(&mut document);
    assert!(document.removable(0, frame, &history).is_ok());
    history.remove(&mut document.pages, 0, frame, &mut Doubled);
    saved(&mut document);
    history.undo(&mut document.pages).unwrap();
    // The frame is not in the file when the layer is made in it.
    make(
        &mut document,
        &mut history,
        Some(frame),
        NewLayer::Ellipse,
        None,
    );
    let read = saved(&mut document);
    same(&document, &read);

    let instance = pick(&document, |layer| layer.kind == "Instance");
    assert_eq!(
        document
            .create(
                0,
                Some(instance),
                NewLayer::Frame,
                [0.0; 2],
                None,
                &mut Doubled
            )
            .err(),
        Some(crate::remove::Refusal::InsideInstance)
    );
}
