//! Resizing what says of itself how it is sized, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::layout::Unmeasured;

/// An instance that hugs what it holds, and overrides its own root's sizing with that.
const INDICATOR: &str = "_legend-indicator";

#[test]
fn an_instance_that_hugs_takes_a_width_and_keeps_it() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = pick(&document, |layer| {
        layer.name == INDICATOR && !layer.in_instance
    });
    let hugs = |document: &Document| document.pages[0].layer(id).unwrap().stack.clone();
    assert_eq!(hugs(&document).unwrap().hug, [true, true]);
    assert!(history.set(
        &mut document.pages,
        0,
        id,
        &Property::Size([231.0, 24.0]),
        &mut Unmeasured,
    ));
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(hugs(&read).unwrap().hug, [false, true]);
    assert_eq!(read.pages[0].layer(id).unwrap().size, [231.0, 24.0]);
    history.undo(&mut document.pages).unwrap();
    same(&saved(&mut document), &open(DESIGN));
}
