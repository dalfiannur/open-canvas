//! Adding, changing, and removing shadows and blurs, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    history::Property,
    paint::{Effect, Shadow},
};

const SHADOW: Effect = Effect::DropShadow {
    shadow: Shadow {
        offset: [3.0, 5.0],
        radius: 7.0,
        spread: 2.0,
        color: Rgba([1.0, 0.0, 0.0, 0.5]),
    },
    behind: false,
};

fn cast(document: &mut Document, history: &mut History, id: u32, effects: &[Effect]) {
    let property = Property::Effects(effects.iter().map(|&effect| (effect, true)).collect());
    assert!(history.set(&mut document.pages, 0, id, &property, &mut Doubled));
}

fn effects(document: &Document, id: u32) -> Vec<Effect> {
    document.pages[0].layer(id).unwrap().effects.clone()
}

/// A shadow with another radius, or a blur.
fn widened(effect: Effect) -> Effect {
    match effect {
        Effect::DropShadow { shadow, behind } => Effect::DropShadow {
            shadow: Shadow {
                radius: shadow.radius + 9.0,
                ..shadow
            },
            behind,
        },
        Effect::InnerShadow(shadow) => Effect::InnerShadow(Shadow {
            radius: shadow.radius + 9.0,
            ..shadow
        }),
        Effect::LayerBlur(radius) => Effect::LayerBlur(radius + 9.0),
        Effect::BackgroundBlur(radius) => Effect::BackgroundBlur(radius + 9.0),
    }
}

#[test]
fn effects_are_added_to_layers_without_any_and_undone_after_saving() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    // One layer of the file's own, and one that only an instance's override can change.
    let ids = [false, true].map(|in_instance| {
        pick(&document, |layer| {
            layer.in_instance == in_instance
                && layer.shape == Shape::Rectangle
                && layer.effects.is_empty()
        })
    });
    let added = [SHADOW, Effect::LayerBlur(4.0)];

    for id in ids {
        cast(&mut document, &mut history, id, &added);
    }
    let read = saved(&mut document);
    for id in ids {
        assert_eq!(effects(&read, id), added);
    }
    same(&document, &read);

    while history.undo(&mut document.pages).is_some() {}
    let read = saved(&mut document);
    for id in ids {
        assert_eq!(effects(&read, id), []);
    }
    same(&document, &read);
}

#[test]
fn an_effect_of_the_file_is_changed_removed_and_brought_back() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    for in_instance in [false, true] {
        let id = pick(&document, |layer| {
            layer.in_instance == in_instance && !layer.effects.is_empty()
        });
        let held = effects(&document, id);
        let mut changed = held.clone();
        changed[0] = widened(changed[0]);
        changed.push(SHADOW);

        cast(&mut document, &mut history, id, &changed);
        history.seal();
        let read = saved(&mut document);
        assert_eq!(effects(&read, id), changed);
        same(&document, &read);

        cast(&mut document, &mut history, id, &[SHADOW]);
        let read = saved(&mut document);
        assert_eq!(effects(&read, id), [SHADOW]);

        history.undo(&mut document.pages).unwrap();
        history.undo(&mut document.pages).unwrap();
        assert_eq!(effects(&document, id), held);
        let read = saved(&mut document);
        assert_eq!(effects(&read, id), held);
        same(&document, &read);
    }
}
