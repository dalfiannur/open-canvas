//! Variants and component properties through the panel.

use open_pencil_native_model::{
    document::Layer,
    props::{BindField, PropKind, PropValue},
};

use super::*;

fn settled(rt: &mut Runtime<Editor>, key: &str) {
    rt.click(key);
    settle(rt);
}

fn choose(rt: &mut Runtime<Editor>, id: u32) {
    rt.state.choose(vec![id]);
    rt.invalidate();
    settle(rt);
}

/// An instance of the page, outside instances, of a set with a variant property of several
/// values, with that property's name, its value, and another.
fn varying(editor: &Editor) -> (u32, String, String, String) {
    fn walk(editor: &Editor, layers: &[Layer]) -> Option<(u32, String, String, String)> {
        layers.iter().find_map(|layer| {
            let document = editor.document.as_ref().unwrap();
            let found = document
                .instance_props(layer)
                .filter(|_| !layer.in_instance)
                .and_then(|props| {
                    let variant = props.variants.into_iter().find(|v| v.options.len() > 1)?;
                    let other = variant.options.iter().find(|o| **o != variant.current)?;
                    Some((
                        layer.id,
                        variant.name,
                        variant.current.clone(),
                        other.clone(),
                    ))
                });
            found.or_else(|| walk(editor, &layer.children))
        })
    }
    walk(editor, &editor.current_page().unwrap().layers).unwrap()
}

#[test]
fn an_instance_picks_another_variant_and_takes_it_back() {
    let mut rt = opened();
    let (id, name, current, other) = varying(&rt.state);
    let def = rt
        .state
        .document
        .as_ref()
        .unwrap()
        .instance_props(layer(&rt.state, id))
        .unwrap()
        .variants
        .iter()
        .find(|v| v.name == name)
        .unwrap()
        .def;
    let component = layer(&rt.state, id).component;
    choose(&mut rt, id);
    settled(&mut rt, &format!("variant-{def}"));
    settled(&mut rt, &format!("value-{other}"));
    assert_eq!(rt.state.notice, None);
    assert_ne!(layer(&rt.state, id).component, component);
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).component, component);
    let document = rt.state.document.as_ref().unwrap();
    let props = document.instance_props(layer(&rt.state, id)).unwrap();
    let shown = props.variants.iter().find(|v| v.name == name).unwrap();
    assert_eq!(shown.current, current);
}

#[test]
fn a_component_takes_a_property_a_layer_binds_and_variants() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    reach(&mut rt, at);
    rt.key(KeyEvent {
        key: Key::Command('k'),
        mods: Mods {
            cmd: true,
            alt: true,
            ..Mods::NONE
        },
    });
    settle(&mut rt);
    let component = rt.state.selected().unwrap();
    assert_eq!(layer(&rt.state, component).kind, "Symbol");
    let text = layer(&rt.state, component).children[0].id;

    choose(&mut rt, text);
    settled(&mut rt, "Apply boolean property");
    settled(&mut rt, "bind-new");
    assert_eq!(rt.state.notice, None);
    let bound = layer(&rt.state, text).bindings.clone();
    assert_eq!(bound.len(), 1);
    assert_eq!(bound[0].field, BindField::Visible);

    choose(&mut rt, component);
    let defs = |editor: &Editor| {
        editor
            .document
            .as_ref()
            .unwrap()
            .definitions(editor.page, component)
    };
    assert_eq!(defs(&rt.state).len(), 1);
    assert_eq!(defs(&rt.state)[0].kind, PropKind::Boolean);
    assert_eq!(defs(&rt.state)[0].initial, Some(PropValue::Bool(true)));
    settled(&mut rt, "Add variant");
    assert_eq!(rt.state.notice, None);
    let added = rt.state.selected().unwrap();
    assert_eq!(layer(&rt.state, added).name, "Property 1=Variant2");
    let set = rt.state.current_page().unwrap().parent_of(added).unwrap();
    assert!(set.props.as_ref().unwrap().set);
    // One step each: the variant, then the property.
    undo(&mut rt);
    assert_eq!(layer(&rt.state, component).kind, "Symbol");
    assert!(rt.state.current_page().unwrap().layer(added).is_none());
}

#[test]
fn an_instance_is_set_by_its_switch_and_text_field() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, id);
    reach(&mut rt, at);
    let command = |rt: &mut Runtime<Editor>, key: char, alt: bool| {
        rt.key(KeyEvent {
            key: Key::Command(key),
            mods: Mods {
                cmd: true,
                alt,
                ..Mods::NONE
            },
        });
        settle(rt);
    };
    command(&mut rt, 'k', true);
    let component = rt.state.selected().unwrap();
    let text = layer(&rt.state, component).children[0].id;
    for button in ["Apply boolean property", "Apply text property"] {
        choose(&mut rt, text);
        settled(&mut rt, button);
        settled(&mut rt, "bind-new");
        assert_eq!(rt.state.notice, None);
    }
    // A copy of a component is an instance of it.
    choose(&mut rt, component);
    command(&mut rt, 'd', false);
    let instance = rt.state.selected().unwrap();
    assert_eq!(layer(&rt.state, instance).kind, "Instance");
    let name = layer(&rt.state, text).name.clone();
    let defs = rt
        .state
        .document
        .as_ref()
        .unwrap()
        .definitions(rt.state.page, component);
    assert_eq!(defs.len(), 2);
    let shown = |editor: &Editor| {
        let text = &layer(editor, instance).children[0];
        (text.visible, text.text.as_ref().unwrap().characters.clone())
    };
    assert_eq!(shown(&rt.state), (true, name.clone()));

    assert_ne!(defs[0].name, defs[1].name);
    enter(&mut rt, &format!("prop-{}", defs[1].id), "Halo");
    settle(&mut rt);
    assert_eq!(shown(&rt.state), (true, "Halo".to_owned()));
    settled(&mut rt, &format!("prop-{}", defs[0].id));
    assert_eq!(shown(&rt.state), (false, "Halo".to_owned()));
    assert_eq!(rt.state.notice, None);
}
