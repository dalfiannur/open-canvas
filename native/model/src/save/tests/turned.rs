//! Turning and mirroring layers, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    document::Affine,
    layout::{Direction, Justify, Unmeasured},
    turn::{Turn, angle, rotated_to, turned},
    view::corners,
};

/// The box `[left, top, right, bottom]` of the layers `ids` on the page.
fn span(document: &Document, ids: &[u32]) -> [f64; 4] {
    let page = &document.pages[0];
    ids.iter()
        .flat_map(|&id| {
            let (layer, world) = page.with_world(id).unwrap();
            corners(layer, &world)
        })
        .fold(
            [f64::MAX, f64::MAX, f64::MIN, f64::MIN],
            |[left, top, right, bottom], (x, y)| {
                [left.min(x), top.min(y), right.max(x), bottom.max(y)]
            },
        )
}

fn near(a: &[f64], b: &[f64]) {
    for (a, b) in a.iter().zip(b) {
        assert!((a - b).abs() < 1e-3, "{a} != {b}");
    }
}

fn give(document: &mut Document, history: &mut History, moves: Vec<(u32, Affine)>) {
    history.seal();
    let mark = history.mark();
    for (id, transform) in moves {
        let property = Property::Transform(transform);
        assert!(history.set(&mut document.pages, 0, id, &property, &mut Unmeasured));
    }
    history.join(mark, false);
    history.seal();
}

/// The first two layers of the page's frame that no instance holds.
fn pair(document: &Document) -> [u32; 2] {
    let free: Vec<u32> = document.pages[0].layers[0]
        .children
        .iter()
        .filter(|layer| !layer.in_instance && layer.visible)
        .map(|layer| layer.id)
        .take(2)
        .collect();
    free.try_into().unwrap()
}

#[test]
fn a_turn_is_about_the_middle_and_comes_back_through_a_save() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    // One no auto layout places.
    let id = pair(&document)[0];
    let held = document.pages[0].layer(id).unwrap().transform;
    let [left, top, right, bottom] = span(&document, &[id]);
    let middle = [f64::midpoint(left, right), f64::midpoint(top, bottom)];

    let turned_to = rotated_to(document.pages[0].layer(id).unwrap(), 30.0);
    give(&mut document, &mut history, vec![(id, turned_to)]);
    let read = saved(&mut document);
    same(&document, &read);
    assert!((angle(&read.pages[0].layer(id).unwrap().transform) - 30.0).abs() < 1e-4);
    let [left, top, right, bottom] = span(&document, &[id]);
    near(
        &[f64::midpoint(left, right), f64::midpoint(top, bottom)],
        &middle,
    );

    history.undo(&mut document.pages).unwrap();
    assert_eq!(document.pages[0].layer(id).unwrap().transform, held);
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn layers_flip_together_and_four_quarter_turns_come_round() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let ids = pair(&document);
    let held = ids.map(|id| document.pages[0].layer(id).unwrap().transform);
    let whole = span(&document, &ids);
    let first = span(&document, &[ids[0]]);

    let moves = turned(&document.pages[0], &ids, Turn::FlipHorizontal);
    give(&mut document, &mut history, moves);
    // The two swap sides within the box they share.
    near(&span(&document, &ids), &whole);
    let [left, top, right, bottom] = first;
    near(
        &span(&document, &[ids[0]]),
        &[
            whole[0] + whole[2] - right,
            top,
            whole[0] + whole[2] - left,
            bottom,
        ],
    );
    let read = saved(&mut document);
    same(&document, &read);

    let moves = turned(&document.pages[0], &ids, Turn::FlipHorizontal);
    give(&mut document, &mut history, moves);
    for _ in 0..4 {
        let moves = turned(&document.pages[0], &ids, Turn::Rotate(-90.0));
        give(&mut document, &mut history, moves);
    }
    for (id, held) in ids.into_iter().zip(held) {
        let now = document.pages[0].layer(id).unwrap().transform;
        near(
            &[now.a, now.b, now.c, now.d, now.tx, now.ty],
            &[held.a, held.b, held.c, held.d, held.tx, held.ty],
        );
    }
}

#[test]
fn a_layer_inside_an_instance_is_not_turned() {
    let document = open(DESIGN);
    let inside = pick(&document, |layer| layer.in_instance);
    assert!(turned(&document.pages[0], &[inside], Turn::FlipVertical).is_empty());
}

#[test]
fn a_child_turned_in_auto_layout_takes_the_room_of_its_box() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let row = pick(&document, |layer| {
        !layer.in_instance
            && layer.stack.as_ref().is_some_and(|stack| {
                stack.direction == Direction::Horizontal
                    && !stack.wrap
                    && stack.justify != Justify::Between
            })
            && layer.children.len() > 1
            && layer.children[..2]
                .iter()
                .all(|child| !child.in_instance && child.visible && !child.place.absolute)
            && (layer.children[0].size[0] - layer.children[0].size[1]).abs() > 4.0
    });
    let row = document.pages[0].layer(row).unwrap();
    let [first, next] = [row.children[0].id, row.children[1].id];
    let [width, height] = row.children[0].size;
    let gap = row.stack.as_ref().unwrap().gap;

    let moves = turned(&document.pages[0], &[first], Turn::Rotate(90.0));
    give(&mut document, &mut history, moves);
    // On its side the first is as wide as it was tall, and the next follows its box by the gap.
    let [left, _, right, _] = span(&document, &[first]);
    near(&[right - left], &[height]);
    near(&[span(&document, &[next])[0] - right], &[gap]);
    assert!((width - height).abs() > 4.0);
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn a_mirrored_layer_that_stands_upright_is_saved() {
    let mut document = open(DESIGN);
    let mut history = History::default();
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
    // Its transform has zeros with a sign, which the file writes without one.
    let moves = turned(&document.pages[0], &[id], Turn::FlipHorizontal);
    give(&mut document, &mut history, moves);
    let read = saved(&mut document);
    same(&document, &read);
}
