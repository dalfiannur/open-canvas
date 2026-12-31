//! Component properties and variants, set on instances and defined on components, through a
//! save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    layout::Unmeasured,
    props::{BindField, PropKind, PropValue},
    variants::InstanceProps,
};

fn held(document: &Document, id: u32) -> &Layer {
    document.pages[0].layer(id).unwrap()
}

/// The id in another reading of the design of the layer `id` of `document`.
fn there(read: &Document, document: &Document, id: u32) -> u32 {
    let guid = held(document, id).guid;
    pick(read, |layer| layer.guid == guid && !layer.in_instance)
}

fn props(document: &Document, id: u32) -> InstanceProps {
    document.instance_props(held(document, id)).unwrap()
}

/// An instance outside instances of a set with a variant property of several values.
fn varying(document: &Document) -> u32 {
    pick(document, |layer| {
        !layer.in_instance
            && document
                .instance_props(layer)
                .is_some_and(|props| props.variants.iter().any(|v| v.options.len() > 1))
    })
}

/// A component made of a text of the design, and an instance of it.
fn component(document: &mut Document, history: &mut History) -> (u32, u32) {
    let text = pick(document, |layer| layer.name == HEADLINE);
    let frame = history.wrap(document, 0, &[text], &mut Unmeasured).unwrap();
    let at = held(document, frame).children[0].transform;
    assert_eq!([at.tx, at.ty], [0.0, 0.0]);
    assert!(history.make_component(&mut document.pages, 0, frame));
    let guid = document.pages[0].layer(frame).unwrap().guid;
    document.commit_edits().unwrap();
    let instance = document
        .instantiate(0, guid, None, [6000.0, 0.0], history)
        .unwrap();
    let id = instance.id;
    assert!(history.append(&mut document.pages, 0, None, instance, &mut Unmeasured));
    (frame, id)
}

#[test]
fn an_instance_shows_another_variant_and_takes_it_back() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = varying(&document);
    let before = props(&document, id);
    let chosen = before
        .variants
        .iter()
        .find(|v| v.options.len() > 1)
        .unwrap()
        .clone();
    let other = chosen
        .options
        .iter()
        .find(|value| **value != chosen.current)
        .unwrap();
    let component = held(&document, id).component;
    document
        .set_variant(&mut history, 0, id, chosen.def, other, &mut Unmeasured)
        .unwrap();
    assert_ne!(held(&document, id).component, component);
    let now = props(&document, id);
    let shown = now.variants.iter().find(|v| v.def == chosen.def).unwrap();
    assert_eq!(&shown.current, other);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(props(&read, there(&read, &document, id)), now);

    history.undo(&mut document.pages).unwrap();
    document.commit_edits().unwrap();
    assert_eq!(held(&document, id).component, component);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(props(&read, there(&read, &document, id)), before);
}

#[test]
fn properties_are_added_bound_set_and_deleted() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (component, instance) = component(&mut document, &mut history);
    let text = document.pages[0].layer(component).unwrap().children[0].id;
    let shown = document
        .add_property(
            &mut history,
            0,
            component,
            PropKind::Boolean,
            "Show text",
            PropValue::Bool(true),
            &mut Unmeasured,
        )
        .unwrap();
    let label = document
        .add_property(
            &mut history,
            0,
            component,
            PropKind::Text,
            "Label",
            PropValue::Text("Halo".into()),
            &mut Unmeasured,
        )
        .unwrap();
    for (field, def) in [(BindField::Visible, shown), (BindField::Text, label)] {
        document
            .bind(&mut history, 0, text, field, Some(def), &mut Unmeasured)
            .unwrap();
    }
    document.propagate().unwrap();
    let names: Vec<String> = props(&document, instance)
        .props
        .iter()
        .map(|(def, _)| def.name.clone())
        .collect();
    assert_eq!(names, ["Show text", "Label"]);
    let characters = |document: &Document| {
        let text = &held(document, instance).children[0];
        (text.visible, text.text.as_ref().unwrap().characters.clone())
    };
    assert_eq!(characters(&document), (true, "Halo".to_owned()));

    document
        .set_property(
            &mut history,
            0,
            instance,
            label,
            PropValue::Text("Dunia".into()),
            &mut Unmeasured,
        )
        .unwrap();
    document
        .set_property(
            &mut history,
            0,
            instance,
            shown,
            PropValue::Bool(false),
            &mut Unmeasured,
        )
        .unwrap();
    assert_eq!(characters(&document), (false, "Dunia".to_owned()));
    let read = saved(&mut document);
    same(&document, &read);
    let read_instance = there(&read, &document, instance);
    let text = &held(&read, read_instance).children[0];
    assert_eq!(text.text.as_ref().unwrap().characters, "Dunia");
    assert_eq!(props(&read, read_instance), props(&document, instance));

    document
        .delete_property(&mut history, 0, component, label, &mut Unmeasured)
        .unwrap();
    document.propagate().unwrap();
    assert_eq!(props(&document, instance).props.len(), 1);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(
        props(&read, there(&read, &document, instance)).props.len(),
        1
    );
}

#[test]
fn a_component_gets_variants_which_an_instance_chooses_between() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (component, instance) = component(&mut document, &mut history);
    let added = document
        .add_variant(&mut history, 0, component, &mut Unmeasured)
        .unwrap();
    document.propagate().unwrap();
    let set = document.pages[0].parent_of(added).unwrap().id;
    assert_eq!(held(&document, added).name, "Property 1=Variant2");
    assert_eq!(held(&document, component).name, "Property 1=Default");
    let [first, second] = [component, added].map(|id| held(&document, id));
    assert_eq!([first.transform.tx, first.transform.ty], [0.0, 0.0]);
    assert_eq!(
        [second.transform.tx, second.transform.ty],
        [0.0, first.size[1] + 16.0]
    );
    let shown = props(&document, instance);
    assert_eq!(shown.variants[0].options, ["Default", "Variant2"]);
    let def = shown.variants[0].def;
    let read = saved(&mut document);
    same(&document, &read);

    document
        .rename_value(
            &mut history,
            0,
            set,
            def,
            "Variant2",
            "Hover",
            &mut Unmeasured,
        )
        .unwrap();
    document.propagate().unwrap();
    assert_eq!(held(&document, added).name, "Property 1=Hover");
    document
        .set_variant(&mut history, 0, instance, def, "Hover", &mut Unmeasured)
        .unwrap();
    assert_eq!(
        held(&document, instance).component,
        Some(held(&document, added).guid)
    );
    let read = saved(&mut document);
    same(&document, &read);
    let shown = props(&read, there(&read, &document, instance));
    assert_eq!(shown.variants[0].current, "Hover");
    assert_eq!(shown.variants[0].options, ["Default", "Hover"]);
}

#[test]
fn components_combine_and_take_another_variant_property() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (first, _) = component(&mut document, &mut history);
    let other = pick(&document, |layer| layer.name == "Figma design system");
    assert!(
        history.make_component(&mut document.pages, 0, other) || {
            let frame = history
                .wrap(&mut document, 0, &[other], &mut Unmeasured)
                .unwrap();
            history.make_component(&mut document.pages, 0, frame)
        }
    );
    let second = pick(&document, |layer| {
        layer.kind == "Symbol" && layer.name == "Figma design system" && !layer.in_instance
    });
    let set = document
        .combine_as_variants(&mut history, 0, &[first, second], &mut Unmeasured)
        .unwrap();
    let size = document
        .add_property(
            &mut history,
            0,
            set,
            PropKind::Variant,
            "Size",
            PropValue::Bool(true),
            &mut Unmeasured,
        )
        .unwrap();
    document.propagate().unwrap();
    let names = |document: &Document, set: u32| -> Vec<String> {
        let set = held(document, set);
        set.children.iter().map(|c| c.name.clone()).collect()
    };
    let named = names(&document, set);
    assert_eq!(named.len(), 2);
    assert!(
        named.iter().all(|name| name.ends_with(", Size=Default")),
        "{named:?}"
    );
    assert!(
        document
            .definitions(0, set)
            .iter()
            .any(|def| def.id == size && def.name == "Size")
    );
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(names(&read, there(&read, &document, set)), named);
}

#[test]
fn a_nested_instance_is_swapped_by_a_property() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (component, _) = component(&mut document, &mut history);
    let nested = pick(&document, |layer| {
        layer.kind == "Instance" && !layer.in_instance
    });
    let original = held(&document, nested).component.unwrap();
    let frame = history
        .wrap(&mut document, 0, &[nested], &mut Unmeasured)
        .unwrap();
    assert!(history.make_component(&mut document.pages, 0, frame));
    let def = document
        .add_property(
            &mut history,
            0,
            frame,
            PropKind::Swap,
            "Icon",
            PropValue::Swap(original),
            &mut Unmeasured,
        )
        .unwrap();
    document
        .bind(
            &mut history,
            0,
            nested,
            BindField::Swap,
            Some(def),
            &mut Unmeasured,
        )
        .unwrap();
    let guid = held(&document, frame).guid;
    document.commit_edits().unwrap();
    let instance = document
        .instantiate(0, guid, None, [8000.0, 0.0], &history)
        .unwrap();
    let id = instance.id;
    assert!(history.append(&mut document.pages, 0, None, instance, &mut Unmeasured));
    let swap = held(&document, component).guid;
    document
        .set_property(
            &mut history,
            0,
            id,
            def,
            PropValue::Swap(swap),
            &mut Unmeasured,
        )
        .unwrap();
    assert_eq!(held(&document, id).children[0].component, Some(swap));
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(
        held(&read, there(&read, &document, id)).children[0].component,
        Some(swap)
    );
}
