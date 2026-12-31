//! Constraints, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::layout::{Constraint, Unmeasured, constrained};

#[test]
fn constraints_are_saved_and_followed_as_the_frame_is_resized() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let make = |document: &mut Document, history: &mut History, parent, kind, at, size| {
        let layer = document
            .create(0, parent, kind, at, Some(size), &mut Unmeasured)
            .unwrap();
        let id = layer.id;
        assert!(history.append(&mut document.pages, 0, parent, layer, &mut Unmeasured));
        id
    };
    let frame = make(
        &mut document,
        &mut history,
        None,
        NewLayer::Frame,
        [5000.0, 0.0],
        [200.0, 100.0],
    );
    let shape = make(
        &mut document,
        &mut history,
        Some(frame),
        NewLayer::Rectangle,
        [10.0, 10.0],
        [20.0, 20.0],
    );
    // Nothing outside a frame takes them.
    assert!(constrained(&document.pages[0], frame).is_empty());
    assert_eq!(constrained(&document.pages[0], shape), [shape]);

    let followed = [Constraint::End, Constraint::Stretch];
    history.seal();
    assert!(history.set(
        &mut document.pages,
        0,
        shape,
        &Property::Constraints(followed),
        &mut Unmeasured,
    ));
    history.seal();
    assert!(history.set(
        &mut document.pages,
        0,
        frame,
        &Property::Size([300.0, 160.0]),
        &mut Unmeasured,
    ));
    let held = document.pages[0].layer(shape).unwrap();
    assert_eq!((held.transform.tx, held.transform.ty), (110.0, 10.0));
    assert_eq!(held.size, [20.0, 80.0]);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(
        read.pages[0].layer(shape).unwrap().place.constraints,
        followed
    );
}

#[test]
fn an_instance_takes_constraints_of_its_own_and_what_it_holds_takes_none() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let instance = pick(&document, |layer| {
        layer.kind == "Instance" && !layer.in_instance
    });
    let inside = document.pages[0].layer(instance).unwrap().children[0].id;
    assert!(constrained(&document.pages[0], inside).is_empty());
    let centred = [Constraint::Center, Constraint::Scale];
    assert!(history.set(
        &mut document.pages,
        0,
        instance,
        &Property::Constraints(centred),
        &mut Unmeasured,
    ));
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(
        read.pages[0].layer(instance).unwrap().place.constraints,
        centred
    );
}
