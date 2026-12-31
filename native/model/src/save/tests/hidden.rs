//! Paints and effects switched off and on, a stroke's position, and clipping, through a save
//! and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    document::StrokeSide,
    history::{PaintList, PaintSlot, effect_entries},
    paint::{Effect, Shadow},
};

const RED: Rgba = Rgba([1.0, 0.0, 0.0, 1.0]);
const BLUE: Rgba = Rgba([0.0, 0.0, 1.0, 1.0]);
const BLUR: Effect = Effect::LayerBlur(4.0);
const SHADOW: Effect = Effect::InnerShadow(Shadow {
    offset: [1.0, 2.0],
    radius: 3.0,
    spread: 0.0,
    color: Rgba([0.0, 0.0, 0.0, 0.5]),
});

fn set(document: &mut Document, history: &mut History, id: u32, property: &Property) {
    history.seal();
    assert!(history.set(&mut document.pages, 0, id, property, &mut Doubled));
    history.seal();
}

/// The colors of a list, those switched off too, and whether each shows.
fn paints(document: &Document, id: u32, list: PaintList) -> Vec<([f32; 4], bool)> {
    list.entries(document.pages[0].layer(id).unwrap())
        .into_iter()
        .map(|entry| (entry.fill.representative().0, entry.shown))
        .collect()
}

/// A layer outside instances with no stroke and one solid fill.
fn plain(document: &Document) -> u32 {
    pick(document, |layer| {
        !layer.in_instance && layer.strokes.is_empty() && layer.fills.len() == 1 && solid(layer)
    })
}

#[test]
fn a_paint_switched_off_stays_in_the_file_and_comes_back_on() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = plain(&document);
    for (index, color) in [RED, BLUE].into_iter().enumerate() {
        let slot = PaintSlot {
            list: PaintList::Strokes,
            index,
            held: Some((color, crate::compose::Blend::Normal, true)),
        };
        set(&mut document, &mut history, id, &Property::Paint(slot));
    }
    let shown = |shown| Property::Shown(PaintList::Strokes, 0, shown);
    set(&mut document, &mut history, id, &shown(false));
    assert_eq!(document.pages[0].layer(id).unwrap().strokes.len(), 1);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(
        paints(&read, id, PaintList::Strokes),
        [(RED.0, false), (BLUE.0, true)]
    );

    // Recolored while off, and switched on in the next session's order.
    set(&mut document, &mut history, id, &Property::Stroke(0, BLUE));
    set(&mut document, &mut history, id, &shown(true));
    let read = saved(&mut document);
    assert_eq!(
        paints(&read, id, PaintList::Strokes),
        [(BLUE.0, true), (BLUE.0, true)]
    );
    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    assert_eq!(
        paints(&saved(&mut document), id, PaintList::Strokes),
        [(RED.0, true), (BLUE.0, true)]
    );
}

#[test]
fn an_override_hides_a_paint_of_an_instance_only() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let inside = pick(&document, |layer| layer.in_instance && solid(layer));
    set(
        &mut document,
        &mut history,
        inside,
        &Property::Shown(PaintList::Fills, 0, false),
    );
    let read = saved(&mut document);
    same(&document, &read);
    assert!(!paints(&read, inside, PaintList::Fills)[0].1);
}

#[test]
fn an_effect_switched_off_keeps_its_place_among_the_others() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = plain(&document);
    let effects = |entries: &[(Effect, bool)]| Property::Effects(entries.to_vec());
    let held = effect_entries(document.pages[0].layer(id).unwrap());
    assert!(held.is_empty());
    set(
        &mut document,
        &mut history,
        id,
        &effects(&[(BLUR, true), (SHADOW, true)]),
    );
    set(
        &mut document,
        &mut history,
        id,
        &effects(&[(BLUR, false), (SHADOW, true)]),
    );
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(
        effect_entries(read.pages[0].layer(id).unwrap()),
        [(BLUR, false), (SHADOW, true)]
    );
    assert_eq!(read.pages[0].layer(id).unwrap().effects, [SHADOW]);
}

#[test]
fn a_strokes_position_and_a_frames_clipping_are_saved() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let frame = pick(&document, |layer| {
        !layer.in_instance && layer.kind == "Frame" && !layer.fits_children && layer.clips
    });
    let was = document.pages[0].layer(frame).unwrap().stroke_side;
    let side = if was == StrokeSide::Outside {
        StrokeSide::Inside
    } else {
        StrokeSide::Outside
    };
    set(
        &mut document,
        &mut history,
        frame,
        &Property::StrokeSide(side),
    );
    set(&mut document, &mut history, frame, &Property::Clips(false));
    let read = saved(&mut document);
    same(&document, &read);
    let shown = read.pages[0].layer(frame).unwrap();
    assert_eq!((shown.stroke_side, shown.clips), (side, false));
    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    same(&saved(&mut document), &open(DESIGN));
}

#[test]
fn a_group_clips_nothing_to_set() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let group = pick(&document, |layer| layer.fits_children && !layer.in_instance);
    assert!(!history.set(
        &mut document.pages,
        0,
        group,
        &Property::Clips(true),
        &mut crate::layout::Unmeasured,
    ));
}
