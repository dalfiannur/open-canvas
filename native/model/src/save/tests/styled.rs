//! Setting a text's own style, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    history::Property,
    text::{Align, Font, LineHeight, Look, Spacing, VerticalAlign},
};

fn set(document: &mut Document, history: &mut History, id: u32, look: Look) {
    let property = Property::Look(Box::new(look));
    assert!(history.set(&mut document.pages, 0, id, &property, &mut Doubled));
    history.seal();
}

fn look(document: &Document, id: u32) -> Look {
    let layer = document.pages[0].layer(id).unwrap();
    layer.text.as_ref().unwrap().look()
}

/// A text of the file's own and one inside an instance.
fn texts(document: &Document) -> [u32; 2] {
    [false, true].map(|in_instance| {
        pick(document, |layer| {
            layer.in_instance == in_instance && layer.text.is_some()
        })
    })
}

#[test]
fn a_text_s_style_is_set_saved_and_taken_back() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    for id in texts(&document) {
        let held = look(&document, id);
        let mut changed = held.clone();
        changed.set_font(Font {
            family: "Inter".into(),
            weight: 600.0,
            italic: true,
        });
        changed.align = Align::Right;
        changed.vertical_align = VerticalAlign::Bottom;
        changed.line_height = Some(LineHeight::Pixels(31.0));
        changed.letter_spacing = Spacing::Pixels(1.5);

        set(&mut document, &mut history, id, changed.clone());
        let read = saved(&mut document);
        assert!(look(&read, id).says(&changed), "{:?}", look(&read, id));
        same(&document, &read);

        history.undo(&mut document.pages).unwrap();
        assert_eq!(look(&document, id), held);
        let read = saved(&mut document);
        assert!(look(&read, id).says(&held), "{:?}", look(&read, id));
        same(&document, &read);
    }
}

#[test]
fn an_alignment_alone_writes_nothing_else_of_the_style() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let [id, _] = texts(&document);
    let held = look(&document, id);
    let mut changed = held.clone();
    changed.align = match held.align {
        Align::Center => Align::Left,
        Align::Left | Align::Right => Align::Center,
    };

    set(&mut document, &mut history, id, changed.clone());
    let read = saved(&mut document);
    let now = look(&read, id);
    assert!(now.says(&changed), "{now:?}");
    assert_eq!(now.font, held.font);
    assert_eq!(now.line_height, held.line_height);
}

#[test]
fn spacing_in_percent_follows_the_size_through_a_save() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let [id, _] = texts(&document);
    let mut spaced = look(&document, id);
    spaced.letter_spacing = Spacing::Percent(-2.0);
    set(&mut document, &mut history, id, spaced);
    saved(&mut document);

    let larger = Property::FontSize(80.0);
    assert!(history.set(&mut document.pages, 0, id, &larger, &mut Doubled));
    let read = saved(&mut document);
    let text = read.pages[0].layer(id).unwrap().text.clone().unwrap();
    assert_eq!(text.letter_spacing, Spacing::Percent(-2.0));
    assert!((text.letter_spacing.pixels(text.size) + 1.6).abs() < 1e-6);
    same(&document, &read);
}
