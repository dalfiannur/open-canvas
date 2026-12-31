//! Main components and instances, through a save and back.

use super::{removed::same, removed::saved, *};
use crate::{layout::Unmeasured, remove::Refusal};

/// A component on the first page holding a rectangle and a text, and its id.
fn component(document: &mut Document, history: &mut History) -> u32 {
    let frame = document
        .create(
            0,
            None,
            NewLayer::Frame,
            [5000.0, 0.0],
            Some([200.0, 100.0]),
            &mut Unmeasured,
        )
        .unwrap();
    let id = frame.id;
    assert!(history.append(&mut document.pages, 0, None, frame, &mut Unmeasured));
    for kind in [NewLayer::Rectangle, NewLayer::Text] {
        let child = document
            .create(0, Some(id), kind, [10.0, 10.0], None, &mut Unmeasured)
            .unwrap();
        assert!(history.append(&mut document.pages, 0, Some(id), child, &mut Unmeasured));
    }
    document.componentable(0, &[id]).unwrap();
    assert!(history.make_component(&mut document.pages, 0, id));
    document.propagate().unwrap();
    id
}

/// An instance of the component `id` put on the page.
fn instance(document: &mut Document, history: &mut History, id: u32) -> u32 {
    let guid = document.pages[0].layer(id).unwrap().guid;
    let placed = document
        .instantiate(0, guid, None, [5000.0, 300.0], history)
        .unwrap();
    let placed_id = placed.id;
    assert!(history.append(&mut document.pages, 0, None, placed, &mut Unmeasured));
    placed_id
}

fn child(document: &Document, id: u32, at: usize) -> &Layer {
    &document.pages[0].layer(id).unwrap().children[at]
}

#[test]
fn a_frame_made_a_component_is_placed_as_instances_that_follow_it() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let main = component(&mut document, &mut history);
    let copy = instance(&mut document, &mut history, main);
    let shown = document.pages[0].layer(copy).unwrap();
    assert_eq!(shown.kind, "Instance");
    assert_eq!(shown.size, [200.0, 100.0]);
    assert_eq!(shown.children.len(), 2);
    assert!(shown.children.iter().all(|child| child.in_instance));
    assert!(
        document
            .components(&history)
            .iter()
            .any(|component| component.guid == document.pages[0].layer(main).unwrap().guid)
    );

    // What the instance says of itself stays when the component changes.
    let overridden = child(&document, copy, 0).id;
    history.set(
        &mut document.pages,
        0,
        overridden,
        &Property::Opacity(0.5),
        &mut Unmeasured,
    );
    history.seal();
    let inside = child(&document, main, 0).id;
    let text = child(&document, main, 1).id;
    // An override in an instance says nothing of the component.
    assert!(!document.instances_stale());
    history.set(
        &mut document.pages,
        0,
        text,
        &Property::Name("Followed".into()),
        &mut Unmeasured,
    );
    history.seal();
    history.set(
        &mut document.pages,
        0,
        inside,
        &Property::Opacity(0.25),
        &mut Unmeasured,
    );
    history.seal();
    assert!(document.instances_stale());
    document.propagate().unwrap();
    assert!(!document.instances_stale());
    assert_eq!(child(&document, copy, 0).opacity, 0.5);
    assert_eq!(child(&document, copy, 1).name, "Followed");
    // Saved, the file holds what the instances follow.
    let read = open(&document.encode().unwrap());
    same(&document, &read);

    // And back again, the instance with it.
    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    assert!(document.instances_stale());
    document.propagate().unwrap();
    assert_eq!(child(&document, copy, 1).name, "Text");
    assert_eq!(child(&document, copy, 0).opacity, 0.5);
}

#[test]
fn a_detached_instance_is_a_frame_that_shows_what_it_did() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let main = component(&mut document, &mut history);
    let copy = instance(&mut document, &mut history, main);
    let overridden = child(&document, copy, 0).id;
    history.set(
        &mut document.pages,
        0,
        overridden,
        &Property::Opacity(0.5),
        &mut Unmeasured,
    );
    history.seal();
    let before = saved(&mut document);
    let count = document.pages[0].layers.len();

    let frame = document.detach(0, copy).unwrap();
    let detached = frame.id;
    assert!(history.detach(&mut document.pages, 0, copy, frame, &mut Unmeasured));
    let shown = document.pages[0].layer(detached).unwrap();
    assert_eq!((shown.kind.as_str(), shown.component), ("Frame", None));
    assert_eq!(shown.children[0].opacity, 0.5);
    assert!(shown.children.iter().all(|child| !child.in_instance));
    assert!(document.pages[0].layer(copy).is_none());
    assert_eq!(document.pages[0].layers.len(), count);
    let read = saved(&mut document);
    same(&document, &read);

    history.undo(&mut document.pages).unwrap();
    same(&saved(&mut document), &before);
}

#[test]
fn every_instance_of_a_design_is_detached_looking_as_it_did() {
    let outer: Vec<u32> = all(&open(DESIGN).pages[0].layers)
        .into_iter()
        .filter(|layer| layer.kind == "Instance" && !layer.in_instance)
        .map(|layer| layer.id)
        .collect();
    // One of them is scaled, and some have another component swapped into them.
    assert!(!outer.is_empty());
    for id in outer {
        let mut document = open(DESIGN);
        let mut history = History::default();
        let shown = document.pages[0].layer(id).unwrap().clone();
        let frame = document.detach(0, id).unwrap();
        let (before, after) = (
            all(std::slice::from_ref(&shown)),
            all(std::slice::from_ref(&frame)),
        );
        assert_eq!(before.len(), after.len(), "{}", shown.name);
        for (before, after) in before.iter().zip(after) {
            assert_eq!(differences(after, before), [], "{}", before.name);
        }
        assert!(history.detach(&mut document.pages, 0, id, frame, &mut Unmeasured));
        let read = saved(&mut document);
        same(&document, &read);
    }
}

#[test]
fn a_copy_of_a_component_is_an_instance_of_it() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let main = component(&mut document, &mut history);
    let guid = document.pages[0].layer(main).unwrap().guid;

    let copy = document.duplicate(0, main).unwrap();
    assert_eq!(
        (copy.kind.as_str(), copy.component),
        ("Instance", Some(guid))
    );
    assert_eq!(copy.children.len(), 2);
    let copy_id = copy.id;
    assert!(history.insert(&mut document.pages, 0, main, copy, &mut Unmeasured));

    let clip = document.copy(0, &[main]).unwrap();
    let pasted = document
        .paste(0, &clip, None, [0.0, 400.0], &history)
        .unwrap()
        .remove(0);
    assert_eq!(pasted.component, Some(guid));
    assert!(history.append(&mut document.pages, 0, None, pasted, &mut Unmeasured));
    let read = saved(&mut document);
    same(&document, &read);
    // A component does not go into itself, even as an instance.
    assert!(matches!(
        document.paste(0, &clip, Some(main), [0.0, 0.0], &history),
        Err(Refusal::PlacesItself(_))
    ));

    // Cut, it is pasted as the component it was.
    history.remove(&mut document.pages, 0, copy_id, &mut Unmeasured);
    let other = document.pages[0]
        .layers
        .iter()
        .find(|layer| layer.component == Some(guid))
        .unwrap()
        .id;
    history.remove(&mut document.pages, 0, other, &mut Unmeasured);
    let clip = document.copy(0, &[main]).unwrap();
    history.remove(&mut document.pages, 0, main, &mut Unmeasured);
    let pasted = document
        .paste(0, &clip, None, [0.0, 0.0], &history)
        .unwrap()
        .remove(0);
    assert_eq!(pasted.kind, "Symbol");
}

#[test]
fn a_component_is_made_of_no_component_and_nothing_inside_one() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let main = component(&mut document, &mut history);
    let inside = child(&document, main, 0).id;
    assert!(matches!(
        document.componentable(0, &[main]),
        Err(Refusal::AlreadyComponent(_))
    ));
    assert!(matches!(
        document.componentable(0, &[inside]),
        Err(Refusal::ComponentInComponent(_))
    ));
    history.undo(&mut document.pages).unwrap();
    assert_eq!(document.pages[0].layer(main).unwrap().kind, "Frame");
    document.componentable(0, &[main]).unwrap();
}

#[test]
fn an_instance_takes_a_component_as_it_is_before_it_was_ever_placed() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let main = component(&mut document, &mut history);
    history.set(
        &mut document.pages,
        0,
        main,
        &Property::Size([320.0, 40.0]),
        &mut Unmeasured,
    );
    let copy = instance(&mut document, &mut history, main);
    assert_eq!(document.pages[0].layer(copy).unwrap().size, [320.0, 40.0]);
    let read = open(&document.encode().unwrap());
    same(&document, &read);
}
