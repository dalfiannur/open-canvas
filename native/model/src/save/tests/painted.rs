//! Adding and removing paints, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    compose::Blend,
    history::{PaintList, PaintSlot, Property},
};

const RED: Rgba = Rgba([1.0, 0.0, 0.0, 1.0]);
const BLUE: Rgba = Rgba([0.0, 0.0, 1.0, 0.5]);

fn slot(list: PaintList, index: usize, color: Option<Rgba>) -> Property {
    Property::Paint(PaintSlot {
        list,
        index,
        held: color.map(|color| (color, Blend::Normal, true)),
    })
}

fn set(document: &mut Document, history: &mut History, id: u32, property: &Property) {
    assert!(history.set(&mut document.pages, 0, id, property, &mut Doubled));
}

fn colors(document: &Document, id: u32, list: PaintList) -> Vec<Option<[f32; 4]>> {
    let paints = list.of(document.pages[0].layer(id).unwrap());
    paints
        .iter()
        .map(|paint| match paint {
            Fill::Solid(Rgba(color)) => Some(*color),
            _ => None,
        })
        .collect()
}

#[test]
fn a_stroke_is_added_to_a_layer_without_one_and_undone_after_saving() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = pick(&document, |layer| {
        !layer.in_instance && layer.shape == Shape::Rectangle && layer.strokes.is_empty()
    });

    set(
        &mut document,
        &mut history,
        id,
        &slot(PaintList::Strokes, 0, Some(RED)),
    );
    set(
        &mut document,
        &mut history,
        id,
        &Property::StrokeWeight(3.0),
    );
    let read = saved(&mut document);
    assert_eq!(colors(&read, id, PaintList::Strokes), [Some(RED.0)]);
    same(&document, &read);

    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    same(&saved(&mut document), &open(DESIGN));
}

#[test]
fn a_gradient_stays_as_solid_paints_come_and_go_over_it() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = pick(&document, |layer| {
        !layer.in_instance && matches!(layer.fills.first(), Some(Fill::Gradient { .. }))
    });
    let had = colors(&document, id, PaintList::Fills).len();

    // One under the gradient, one over all.
    set(
        &mut document,
        &mut history,
        id,
        &slot(PaintList::Fills, 0, Some(RED)),
    );
    set(
        &mut document,
        &mut history,
        id,
        &slot(PaintList::Fills, had + 1, Some(BLUE)),
    );
    let read = saved(&mut document);
    let written = colors(&read, id, PaintList::Fills);
    assert_eq!(written.len(), had + 2);
    assert_eq!(written[..2], [Some(RED.0), None]);
    same(&document, &read);

    // The gradient cannot be taken out, as nothing could put it back.
    let gradient = slot(PaintList::Fills, 1, None);
    assert!(!history.set(&mut document.pages, 0, id, &gradient, &mut Doubled));
    set(
        &mut document,
        &mut history,
        id,
        &slot(PaintList::Fills, 0, None),
    );
    set(&mut document, &mut history, id, &Property::Fill(had, RED));
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(colors(&read, id, PaintList::Fills)[0], None);
}

#[test]
fn a_removed_paint_comes_back_after_a_save() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = pick(&document, |layer| {
        !layer.in_instance && layer.fills.len() == 1 && solid(layer)
    });

    set(
        &mut document,
        &mut history,
        id,
        &slot(PaintList::Fills, 0, None),
    );
    let read = saved(&mut document);
    assert_eq!(colors(&read, id, PaintList::Fills), []);

    history.undo(&mut document.pages).unwrap();
    same(&saved(&mut document), &open(DESIGN));
}

/// The paints of the record named `name`, as their bytes.
fn paints_of(file: &[u8], name: &str) -> Vec<Vec<u8>> {
    let fig = FigDocument::open(file).unwrap();
    fig.index
        .records
        .iter()
        .find_map(|record| {
            let fields = Fields::parse(
                &fig.schema,
                fig.index.ids.node_change,
                &fig.message,
                record.span.start as usize,
            )
            .unwrap();
            let named = fields.get("name")?.strip_suffix(&[0])?;
            (named == name.as_bytes()).then(|| {
                let paints = fields.list("fillPaints").unwrap();
                paints.iter().map(Fields::encode).collect()
            })
        })
        .unwrap()
}

#[test]
fn a_new_paint_goes_over_the_files_hidden_ones() {
    // A frame whose fills are all hidden, so that it shows none.
    const FRAME: &str = "Bubble Charts";
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = pick(&document, |layer| layer.name == FRAME);
    assert!(document.pages[0].layer(id).unwrap().fills.is_empty());
    let hidden = paints_of(DESIGN, FRAME);
    assert!(!hidden.is_empty());

    set(
        &mut document,
        &mut history,
        id,
        &slot(PaintList::Fills, hidden.len(), Some(RED)),
    );
    let file = document.encode().unwrap();
    let written = paints_of(&file, FRAME);
    assert_eq!(written.len(), hidden.len() + 1);
    assert_eq!(written[..hidden.len()], hidden[..]);
}

#[test]
fn an_instances_paints_are_saved_as_its_override() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = pick(&document, |layer| {
        layer.in_instance && layer.fills.len() == 1 && solid(layer)
    });

    set(
        &mut document,
        &mut history,
        id,
        &slot(PaintList::Fills, 1, Some(BLUE)),
    );
    set(
        &mut document,
        &mut history,
        id,
        &slot(PaintList::Fills, 0, None),
    );
    let read = saved(&mut document);
    assert_eq!(colors(&read, id, PaintList::Fills), [Some(BLUE.0)]);
    same(&document, &read);
    // No other layer of the component changed with it.
    assert_eq!(differing(&read, &open(DESIGN)), [id]);
}
