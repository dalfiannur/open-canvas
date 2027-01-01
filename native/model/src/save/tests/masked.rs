//! Masks set, changed, and taken off, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    compose::Mask, create::NewLayer, history::Property, layout::Unmeasured, view::hit_test,
};

fn held(document: &Document, id: u32) -> &Layer {
    document.pages[0].layer(id).unwrap()
}

/// A square under a wider one, both of the page, and far from what it holds.
fn squares(document: &mut Document, history: &mut History) -> [u32; 2] {
    [[7000.0, 100.0], [7000.0, 300.0]].map(|[x, width]| {
        let layer = document
            .create(
                0,
                None,
                NewLayer::Rectangle,
                [x, 0.0],
                Some([width, 100.0]),
                &mut Unmeasured,
            )
            .unwrap();
        let id = layer.id;
        assert!(history.append(&mut document.pages, 0, None, layer, &mut Unmeasured));
        id
    })
}

#[test]
fn a_mask_and_its_kind_are_saved_and_undone() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let [lower, _] = squares(&mut document, &mut history);
    let set = |document: &mut Document, history: &mut History, mask| {
        history.seal();
        assert!(history.set(
            &mut document.pages,
            0,
            lower,
            &Property::Mask(mask),
            &mut Unmeasured
        ));
        let read = saved(document);
        same(document, &read);
    };
    for mask in Mask::ALL {
        set(&mut document, &mut history, Some(mask));
        assert_eq!(held(&document, lower).mask, Some(mask));
    }
    set(&mut document, &mut history, None);
    assert_eq!(held(&document, lower).mask, None);

    history.undo(&mut document.pages).unwrap();
    assert_eq!(held(&document, lower).mask, Some(Mask::Luminance));
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn a_click_goes_through_what_a_mask_cuts_away() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let [lower, upper] = squares(&mut document, &mut history);
    // Past the narrow square, on the wide one above it.
    let beside = [7200.0, 50.0];
    assert_eq!(hit_test(&document.pages[0], beside), Some(upper));
    assert!(history.set(
        &mut document.pages,
        0,
        lower,
        &Property::Mask(Some(Mask::Alpha)),
        &mut Unmeasured
    ));
    assert_eq!(hit_test(&document.pages[0], beside), None);
    assert_eq!(hit_test(&document.pages[0], [7050.0, 50.0]), Some(upper));
}
