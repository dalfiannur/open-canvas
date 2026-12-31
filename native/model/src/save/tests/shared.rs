//! Styles made, followed, edited, and deleted, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    history::effect_entries,
    layout::Unmeasured,
    paint::{ADDED, Effect},
    styles::{Style, StyleSlot},
};

/// A paint style of the design, and a text style one of its texts follows.
const GREEN: &str = "Green/500";

fn named(document: &Document, name: &str) -> Style {
    document
        .styles()
        .find(|style| style.name == name)
        .unwrap()
        .clone()
}

fn held(document: &Document, id: u32) -> &Layer {
    document.pages[0].layer(id).unwrap()
}

fn color(layer: &Layer) -> Option<Rgba> {
    match layer.fills.first() {
        Some(&Fill::Solid(color)) => Some(color),
        _ => None,
    }
}

/// `effect` blurring by `radius`.
fn blurred(mut effect: Effect, radius: f32) -> Effect {
    match &mut effect {
        Effect::DropShadow { shadow, .. } | Effect::InnerShadow(shadow) => {
            shadow.radius = radius;
        }
        Effect::LayerBlur(blur) | Effect::BackgroundBlur(blur) => *blur = radius,
    }
    effect
}

/// A filled rectangle of no style, put on the first page.
fn rectangle(document: &mut Document, history: &mut History) -> u32 {
    let rectangle = document
        .create(
            0,
            None,
            NewLayer::Rectangle,
            [5000.0, 0.0],
            Some([20.0, 10.0]),
            &mut Unmeasured,
        )
        .unwrap();
    let id = rectangle.id;
    assert!(history.append(&mut document.pages, 0, None, rectangle, &mut Unmeasured));
    id
}

/// A text of the first page, outside instances, that follows a text style.
fn styled_text(document: &Document) -> u32 {
    pick(document, |layer| {
        layer.styles.text.is_some() && !layer.in_instance
    })
}

#[test]
fn the_styles_of_a_file_and_the_layers_that_follow_them_are_read() {
    let document = open(DESIGN);
    let kinds = |kind| document.styles().filter(|style| style.kind == kind).count();
    assert_eq!(kinds(crate::styles::StyleKind::Paint), 8);
    assert_eq!(kinds(crate::styles::StyleKind::Text), 14);
    assert_eq!(kinds(crate::styles::StyleKind::Effect), 11);
    // Named by the library key, as Figma names a file's own styles.
    let text = held(&document, styled_text(&document));
    let style = document.style(text.styles.text.unwrap()).unwrap();
    assert_eq!(
        style.text.as_ref().unwrap().size,
        text.text.as_ref().unwrap().size
    );
}

#[test]
fn a_layer_follows_a_paint_style_and_leaves_it_again() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = rectangle(&mut document, &mut history);
    let green = named(&document, GREEN);
    let paint = |style: &Style| match style.paints.first().map(|entry| &entry.fill) {
        Some(&Fill::Solid(color)) => Some(color),
        _ => None,
    };
    assert!(history.link(
        &mut document.pages,
        0,
        &[id],
        StyleSlot::Fill,
        Some(green.guid),
        &mut Unmeasured,
    ));
    assert_eq!(color(held(&document, id)), paint(&green));
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(held(&read, id).styles.fill, Some(green.guid));

    // Detached, it keeps the color.
    assert!(history.link(
        &mut document.pages,
        0,
        &[id],
        StyleSlot::Fill,
        None,
        &mut Unmeasured,
    ));
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(held(&read, id).styles.fill, None);
    assert_eq!(color(held(&read, id)), paint(&green));

    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(held(&read, id).styles.fill, None);
}

#[test]
fn a_color_changed_by_hand_takes_a_layer_off_its_style() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = rectangle(&mut document, &mut history);
    let green = named(&document, GREEN).guid;
    history.link(
        &mut document.pages,
        0,
        &[id],
        StyleSlot::Fill,
        Some(green),
        &mut Unmeasured,
    );
    saved(&mut document);
    let red = Rgba([1.0, 0.0, 0.0, 1.0]);
    assert!(history.set(
        &mut document.pages,
        0,
        id,
        &Property::Fill(0, red),
        &mut Unmeasured,
    ));
    assert_eq!(held(&document, id).styles.fill, None);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(color(held(&read, id)), Some(red));
    assert_eq!(held(&read, id).styles.fill, None);
    history.undo(&mut document.pages).unwrap();
    assert_eq!(held(&document, id).styles.fill, Some(green));
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn a_text_leaves_its_style_and_follows_another() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = styled_text(&document);
    let own = held(&document, id).styles.text.unwrap();
    assert!(history.link(
        &mut document.pages,
        0,
        &[id],
        StyleSlot::Text,
        None,
        &mut Unmeasured,
    ));
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(held(&read, id).styles.text, None);

    let other = document
        .styles()
        .find(|style| style.kind == crate::styles::StyleKind::Text && style.guid != own)
        .unwrap()
        .clone();
    assert!(history.link(
        &mut document.pages,
        0,
        &[id],
        StyleSlot::Text,
        Some(other.guid),
        &mut Unmeasured,
    ));
    let text = held(&document, id).text.as_ref().unwrap();
    assert_eq!(text.size, other.text.as_ref().unwrap().size);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(held(&read, id).styles.text, Some(other.guid));

    history.undo(&mut document.pages).unwrap();
    history.undo(&mut document.pages).unwrap();
    assert_eq!(held(&document, id).styles.text, Some(own));
    same(&saved(&mut document), &open(DESIGN));
}

#[test]
fn an_edited_style_is_taken_by_every_layer_that_follows_it() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let ids = [0, 1].map(|_| rectangle(&mut document, &mut history));
    let mut style = named(&document, GREEN);
    history.link(
        &mut document.pages,
        0,
        &ids,
        StyleSlot::Fill,
        Some(style.guid),
        &mut Unmeasured,
    );
    saved(&mut document);
    let before = style.clone();
    let blue = Rgba([0.0, 0.0, 1.0, 1.0]);
    style.name = "Blue/500".to_owned();
    style.paints[0].fill = Fill::Solid(blue);
    // Typed or dragged, one step of many values.
    let mut dimmed = style.clone();
    dimmed.paints[0].fill = Fill::Solid(Rgba([0.0, 0.0, 0.5, 1.0]));
    assert!(history.edit_style(&mut document.pages, &dimmed, &mut Unmeasured));
    assert!(history.edit_style(&mut document.pages, &style, &mut Unmeasured));
    for id in ids {
        assert_eq!(color(held(&document, id)), Some(blue));
        assert_eq!(held(&document, id).styles.fill, Some(style.guid));
    }
    let read = saved(&mut document);
    same(&document, &read);
    assert!(named(&read, "Blue/500").says(&style));
    assert_eq!(color(held(&read, ids[0])), Some(blue));

    history.undo(&mut document.pages).unwrap();
    assert_eq!(named(&document, GREEN), before);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(color(held(&read, ids[1])), color(held(&document, ids[1])));
}

#[test]
fn a_deleted_style_leaves_its_layers_as_they_look() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = styled_text(&document);
    let mut style = document
        .style(held(&document, id).styles.text.unwrap())
        .unwrap()
        .clone();
    let size = held(&document, id).text.as_ref().unwrap().size;
    style.removed = true;
    assert!(history.edit_style(&mut document.pages, &style, &mut Unmeasured));
    assert!(document.styles().all(|held| held.guid != style.guid));
    assert_eq!(held(&document, id).styles.text, None);
    let read = saved(&mut document);
    same(&document, &read);
    assert!(read.styles().all(|held| held.guid != style.guid));
    assert_eq!(held(&read, id).text.as_ref().unwrap().size, size);

    history.undo(&mut document.pages).unwrap();
    let read = saved(&mut document);
    same(&read, &open(DESIGN));
    assert_eq!(read.styles().count(), open(DESIGN).styles().count());
}

#[test]
fn a_style_is_made_of_a_layer_and_of_nothing() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = rectangle(&mut document, &mut history);
    let count = document.styles().count();
    let made = document
        .create_style("Brand/Grey", StyleSlot::Fill, Some((0, id)))
        .unwrap();
    history.add_style(&mut document.pages, made);
    history.link(
        &mut document.pages,
        0,
        &[id],
        StyleSlot::Fill,
        Some(made),
        &mut Unmeasured,
    );
    let text = document
        .create_style("Body", StyleSlot::Text, None)
        .unwrap();
    history.add_style(&mut document.pages, text);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(read.styles().count(), count + 2);
    assert_eq!(named(&read, "Brand/Grey").paints.len(), 1);
    assert_eq!(named(&read, "Body").text.as_ref().unwrap().size, 12.0);
    assert_eq!(held(&read, id).styles.fill, Some(made));

    // Undone, the styles are gone and the layer follows none.
    for _ in 0..3 {
        history.undo(&mut document.pages).unwrap();
    }
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(read.styles().count(), count);
    assert_eq!(held(&read, id).styles.fill, None);
}

#[test]
fn a_layer_follows_an_effect_style_until_its_effects_change() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = rectangle(&mut document, &mut history);
    let made = document
        .create_style("Lift", StyleSlot::Effect, None)
        .unwrap();
    history.add_style(&mut document.pages, made);
    assert!(history.link(
        &mut document.pages,
        0,
        &[id],
        StyleSlot::Effect,
        Some(made),
        &mut Unmeasured,
    ));
    assert_eq!(effect_entries(held(&document, id)), [(ADDED, true)]);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(held(&read, id).styles.effect, Some(made));

    let mut style = document.style(made).unwrap().clone();
    style.effects[0].0 = blurred(ADDED, 20.0);
    style.effects.push((Effect::LayerBlur(3.0), false));
    assert!(history.edit_style(&mut document.pages, &style, &mut Unmeasured));
    assert_eq!(effect_entries(held(&document, id)), style.effects);
    let read = saved(&mut document);
    same(&document, &read);
    assert!(named(&read, "Lift").says(&style));
    assert_eq!(effect_entries(held(&read, id)), style.effects);

    // An effect of its own takes the layer off the style, keeping the others.
    let mut own = style.effects.clone();
    own.truncate(1);
    assert!(history.set(
        &mut document.pages,
        0,
        id,
        &Property::Effects(own.clone()),
        &mut Unmeasured,
    ));
    assert_eq!(held(&document, id).styles.effect, None);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(held(&read, id).styles.effect, None);
    assert_eq!(effect_entries(held(&read, id)), own);

    history.undo(&mut document.pages).unwrap();
    assert_eq!(held(&document, id).styles.effect, Some(made));
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn every_style_edited_at_once_is_saved() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let styles: Vec<Style> = document.styles().cloned().collect();
    for mut style in styles {
        if let Some(text) = &mut style.text {
            text.size += 3.0;
        }
        for entry in &mut style.paints {
            entry.fill = Fill::Solid(Rgba([0.25, 0.5, 0.75, 1.0]));
        }
        // Instances scaled among those that follow them.
        for (effect, _) in &mut style.effects {
            *effect = blurred(*effect, 7.0);
        }
        history.edit_style(&mut document.pages, &style, &mut Unmeasured);
        history.seal();
    }
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn a_style_put_on_text_in_a_scaled_instance_is_saved_and_edited() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let text = pick(&document, |layer| {
        layer.scales.is_some() && layer.text.is_some()
    });
    let mut style = document
        .styles()
        .find(|style| style.kind == crate::styles::StyleKind::Text)
        .unwrap()
        .clone();
    assert!(history.link(
        &mut document.pages,
        0,
        &[text],
        StyleSlot::Text,
        Some(style.guid),
        &mut Unmeasured,
    ));
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(held(&read, text).styles.text, Some(style.guid));
    style.text.as_mut().unwrap().size += 5.0;
    assert!(history.edit_style(&mut document.pages, &style, &mut Unmeasured));
    let read = saved(&mut document);
    assert_eq!(held(&read, text).styles.text, Some(style.guid));
}
