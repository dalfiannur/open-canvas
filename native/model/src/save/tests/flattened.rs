//! Layers flattened into a vector, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    boolean::BooleanOp,
    compose::Blend,
    create::NewLayer,
    document::PathCommand,
    history::{PaintList, PaintSlot, Property},
    layout::Unmeasured,
    paint::Rgba,
};

const RED: Rgba = Rgba([1.0, 0.0, 0.0, 1.0]);

fn held(document: &Document, id: u32) -> &Layer {
    document.pages[0].layer(id).unwrap()
}

fn added(document: &mut Document, history: &mut History, kind: NewLayer, x: f64) -> u32 {
    let layer = document
        .create(
            0,
            None,
            kind,
            [x, 0.0],
            Some([100.0, 100.0]),
            &mut Unmeasured,
        )
        .unwrap();
    let id = layer.id;
    assert!(history.append(&mut document.pages, 0, None, layer, &mut Unmeasured));
    id
}

fn flattened(document: &mut Document, history: &mut History, ids: &[u32]) -> u32 {
    let flattening = document.flatten(0, ids).unwrap();
    let id = flattening.id();
    assert!(history.flatten(&mut document.pages, 0, flattening, &mut Unmeasured));
    id
}

fn frame(layer: &Layer) -> [f64; 4] {
    [
        layer.transform.tx,
        layer.transform.ty,
        layer.size[0],
        layer.size[1],
    ]
}

#[test]
fn shapes_become_one_vector_with_the_top_paint() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let square = added(&mut document, &mut history, NewLayer::Rectangle, 7000.0);
    let circle = added(&mut document, &mut history, NewLayer::Ellipse, 7050.0);
    let red = Property::Paint(PaintSlot {
        list: PaintList::Fills,
        index: 0,
        held: Some((RED, Blend::Normal, true)),
    });
    assert!(history.set(&mut document.pages, 0, circle, &red, &mut Unmeasured));

    let id = flattened(&mut document, &mut history, &[square, circle]);
    let vector = held(&document, id);
    assert_eq!(vector.kind, "Vector");
    assert_eq!(frame(vector), [7000.0, 0.0, 150.0, 100.0]);
    assert_eq!(vector.fills[0].representative(), RED);
    // A region each, both in the geometry and in the network.
    assert_eq!(vector.outlines.len(), 2);
    assert_eq!(vector.network_outlines.len(), 2);
    assert!(document.pages[0].layer(square).is_none());
    assert!(document.pages[0].layer(circle).is_none());

    let read = saved(&mut document);
    same(&document, &read);

    history.undo(&mut document.pages).unwrap();
    assert!(document.pages[0].layer(id).is_none());
    assert!(document.pages[0].layer(square).is_some());
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn a_boolean_operation_and_a_group_flatten_to_their_outlines() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let squares =
        [7000.0, 7050.0].map(|x| added(&mut document, &mut history, NewLayer::Rectangle, x));
    let grouping = document.combine(0, &squares, BooleanOp::Exclude).unwrap();
    let boolean = grouping.id();
    assert!(history.group(&mut document.pages, 0, grouping, &mut Unmeasured));
    let drawn = held(&document, boolean).outlines.clone();

    let id = flattened(&mut document, &mut history, &[boolean]);
    let vector = held(&document, id);
    assert_eq!(vector.name, "Exclude");
    assert_eq!(frame(vector), [7000.0, 0.0, 150.0, 100.0]);
    assert_eq!(vector.network_outlines.len(), drawn.len());
    assert!(vector.children.is_empty());

    let pair = [7300.0, 7450.0].map(|x| added(&mut document, &mut history, NewLayer::Rectangle, x));
    let grouping = document.group(0, &pair).unwrap();
    let group = grouping.id();
    assert!(history.group(&mut document.pages, 0, grouping, &mut Unmeasured));
    let id = flattened(&mut document, &mut history, &[group]);
    assert_eq!(frame(held(&document, id)), [7300.0, 0.0, 250.0, 100.0]);
    assert!(document.flatten(0, &[id]).is_err());
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn a_line_stays_open_and_an_inside_stroke_keeps_its_outline() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let line = added(&mut document, &mut history, NewLayer::Line, 7000.0);
    let id = flattened(&mut document, &mut history, &[line]);
    let vector = held(&document, id);
    assert!(vector.outlines.is_empty());
    assert_eq!(vector.network_outlines.len(), 1);
    assert!(!vector.stroke_outlines.is_empty());

    let square = added(&mut document, &mut history, NewLayer::Rectangle, 7300.0);
    let stroke = Property::Paint(PaintSlot {
        list: PaintList::Strokes,
        index: 0,
        held: Some((RED, Blend::Normal, true)),
    });
    assert!(history.set(&mut document.pages, 0, square, &stroke, &mut Unmeasured));
    let id = flattened(&mut document, &mut history, &[square]);
    let vector = held(&document, id);
    assert_eq!(vector.strokes[0].representative(), RED);
    assert!(!vector.stroke_outlines.is_empty());
    let read = saved(&mut document);
    same(&document, &read);
}

/// The layers of the first page that `wanted` picks, none inside an instance, each with its box
/// in its parent.
fn picked(document: &Document, wanted: fn(&Layer) -> bool) -> Vec<(u32, [f64; 4])> {
    fn walk(layers: &[Layer], wanted: fn(&Layer) -> bool, found: &mut Vec<(u32, [f64; 4])>) {
        for layer in layers {
            if wanted(layer) && !layer.in_instance {
                found.push((layer.id, frame(layer)));
            }
            walk(&layer.children, wanted, found);
        }
    }
    let mut found = Vec::new();
    walk(&document.pages[0].layers, wanted, &mut found);
    found
}

#[test]
fn a_text_flattens_to_its_glyphs_inside_its_box() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let &(text, [x, y, width, height]) = picked(&document, |layer| {
        layer
            .text
            .as_ref()
            .is_some_and(|text| text.characters.len() > 3)
    })
    .first()
    .unwrap();
    let id = flattened(&mut document, &mut history, &[text]);
    let vector = held(&document, id);
    assert_eq!(vector.kind, "Vector");
    assert!(!vector.outlines.is_empty());
    let [left, top, wide, tall] = frame(vector);
    // Upright glyphs stand inside the box of their text; upside down ones would rise above it.
    let slack = height * 0.25;
    assert!(
        left >= x - slack && left + wide <= x + width + slack,
        "{left} {wide}"
    );
    assert!(
        top >= y - 1.0 && top + tall <= y + height + slack,
        "{top} {tall} in {y} {height}"
    );
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn vectors_merge_their_networks() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let vectors = picked(&document, |layer| {
        layer.kind == "Vector" && layer.visible && !layer.network_outlines.is_empty()
    });
    let two = [vectors[0].0, vectors[1].0];
    let segments = |layer: &Layer| {
        let commands = layer.network_outlines.iter().flat_map(|o| &o.commands);
        commands
            .filter(|c| matches!(c, PathCommand::Line(_) | PathCommand::Cubic(..)))
            .count()
    };
    let had: usize = two.iter().map(|&id| segments(held(&document, id))).sum();
    let id = flattened(&mut document, &mut history, &two);
    assert_eq!(segments(held(&document, id)), had);
    let read = saved(&mut document);
    same(&document, &read);
}
