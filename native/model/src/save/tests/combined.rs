//! Boolean operations made, edited, and taken apart, through a save and back.

use kurbo::{BezPath, Point, Shape as _};

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    boolean::BooleanOp, create::NewLayer, document::PathCommand, history::Property,
    layout::Unmeasured,
};

fn held(document: &Document, id: u32) -> &Layer {
    document.pages[0].layer(id).unwrap()
}

/// Two squares of side 100, the upper one half a side across and down, combined.
fn combined(document: &mut Document, history: &mut History, op: BooleanOp) -> (u32, [u32; 2]) {
    let squares = [[7000.0, 0.0], [7050.0, 50.0]].map(|origin| {
        let layer = document
            .create(
                0,
                None,
                NewLayer::Rectangle,
                origin,
                Some([100.0, 100.0]),
                &mut Unmeasured,
            )
            .unwrap();
        let id = layer.id;
        assert!(history.append(&mut document.pages, 0, None, layer, &mut Unmeasured));
        id
    });
    let grouping = document.combine(0, &squares, op).unwrap();
    let id = grouping.id();
    assert!(history.group(&mut document.pages, 0, grouping, &mut Unmeasured));
    (id, squares)
}

/// Where a layer is on the page, and how large.
fn frame(layer: &Layer) -> [f64; 4] {
    [
        layer.transform.tx,
        layer.transform.ty,
        layer.size[0],
        layer.size[1],
    ]
}

/// Whether the outline of a boolean operation covers a point of the page.
fn covers(layer: &Layer, [x, y]: [f64; 2]) -> bool {
    let at = |[x, y]: [f32; 2]| Point::new(f64::from(x), f64::from(y));
    let mut path = BezPath::new();
    for command in layer.outlines.iter().flat_map(|outline| &outline.commands) {
        match *command {
            PathCommand::Move(to) => path.move_to(at(to)),
            PathCommand::Line(to) => path.line_to(at(to)),
            PathCommand::Cubic(a, b, to) => path.curve_to(at(a), at(b), at(to)),
            PathCommand::Close => path.close_path(),
        }
    }
    path.winding(Point::new(x - layer.transform.tx, y - layer.transform.ty)) % 2 != 0
}

/// Which of a point of the lower square alone, of both, and of the upper alone are covered.
fn covered(layer: &Layer) -> [bool; 3] {
    [[7025.0, 25.0], [7075.0, 75.0], [7125.0, 125.0]].map(|at| covers(layer, at))
}

#[test]
fn layers_combine_by_each_operation() {
    for (op, expected, size) in [
        (
            BooleanOp::Union,
            [true, true, true],
            [7000.0, 0.0, 150.0, 150.0],
        ),
        (
            BooleanOp::Subtract,
            [true, false, false],
            [7000.0, 0.0, 100.0, 100.0],
        ),
        (
            BooleanOp::Intersect,
            [false, true, false],
            [7050.0, 50.0, 50.0, 50.0],
        ),
        (
            BooleanOp::Exclude,
            [true, false, true],
            [7000.0, 0.0, 150.0, 150.0],
        ),
    ] {
        let mut document = open(DESIGN);
        let mut history = History::default();
        let (id, squares) = combined(&mut document, &mut history, op);
        let layer = held(&document, id);
        assert_eq!(layer.name, op.label());
        assert_eq!(layer.boolean, Some(op));
        assert_eq!(layer.children.len(), 2);
        assert_eq!(covered(layer), expected, "{op:?}");
        assert_eq!(frame(layer), size, "{op:?}");
        assert_eq!(layer.fills, held(&document, squares[0]).fills);
        let read = saved(&mut document);
        same(&document, &read);
        let again = read.pages[0].layers.last().unwrap();
        assert_eq!(covered(again), expected, "{op:?}");
        assert_eq!(frame(again), size, "{op:?}");
    }
}

#[test]
fn a_boolean_follows_its_operation_and_operands_and_comes_apart() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let (id, [_, upper]) = combined(&mut document, &mut history, BooleanOp::Union);
    saved(&mut document);
    history.seal();
    let op = Property::Operation(BooleanOp::Intersect);
    assert!(history.set(&mut document.pages, 0, id, &op, &mut Unmeasured));
    assert_eq!(covered(held(&document, id)), [false, true, false]);
    assert_eq!(frame(held(&document, id)), [7050.0, 50.0, 50.0, 50.0]);
    let read = saved(&mut document);
    same(&document, &read);

    history.undo(&mut document.pages).unwrap();
    assert_eq!(covered(held(&document, id)), [true, true, true]);
    assert_eq!(frame(held(&document, id)), [7000.0, 0.0, 150.0, 150.0]);

    // The upper square moves off the lower one: the union grows to hold both.
    history.seal();
    let [x, y] = [
        held(&document, upper).transform.tx,
        held(&document, upper).transform.ty,
    ];
    let away = Property::Position([x + 150.0, y]);
    assert!(history.set(&mut document.pages, 0, upper, &away, &mut Unmeasured));
    let layer = held(&document, id);
    assert_eq!(frame(layer), [7000.0, 0.0, 300.0, 150.0]);
    assert_eq!(covered(layer), [true, true, false]);
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(
        frame(read.pages[0].layers.last().unwrap()),
        [7000.0, 0.0, 300.0, 150.0]
    );

    history.undo(&mut document.pages).unwrap();
    assert_eq!(covered(held(&document, id)), [true, true, true]);
    document.ungroupable(0, id).unwrap();
    let held = history.ungroup(&mut document.pages, 0, id, &mut Unmeasured);
    assert_eq!(held.len(), 2);
    assert!(document.pages[0].layer(id).is_none());
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn round_shapes_combine_with_cornered_ones() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let shapes = [
        (NewLayer::Rectangle, [7000.0, 0.0]),
        (NewLayer::Ellipse, [7050.0, 50.0]),
    ]
    .map(|(kind, origin)| {
        let layer = document
            .create(0, None, kind, origin, Some([100.0, 100.0]), &mut Unmeasured)
            .unwrap();
        let id = layer.id;
        assert!(history.append(&mut document.pages, 0, None, layer, &mut Unmeasured));
        id
    });
    let grouping = document.combine(0, &shapes, BooleanOp::Subtract).unwrap();
    let id = grouping.id();
    assert!(history.group(&mut document.pages, 0, grouping, &mut Unmeasured));
    let layer = held(&document, id);
    assert_eq!(covered(layer), [true, false, false]);
    assert_eq!(frame(layer), [7000.0, 0.0, 100.0, 100.0]);
    // The corner of the square the circle's box reaches into, which the circle does not.
    assert!(covers(layer, [7055.0, 55.0]));
}

#[test]
fn a_text_cannot_be_combined() {
    let mut document = open(DESIGN);
    let text = pick(&document, |layer| layer.name == HEADLINE);
    let other = pick(&document, |layer| layer.name == "Figma design system");
    assert!(
        document
            .combine(0, &[text, other], BooleanOp::Union)
            .is_err()
    );
}

#[test]
fn a_combination_takes_paint_not_yet_saved() {
    const RED: crate::paint::Rgba = crate::paint::Rgba([1.0, 0.0, 0.0, 1.0]);
    let mut document = open(DESIGN);
    let mut history = History::default();
    let squares = [7000.0, 7050.0].map(|x| {
        let layer = document
            .create(
                0,
                None,
                NewLayer::Rectangle,
                [x, 0.0],
                Some([100.0, 100.0]),
                &mut Unmeasured,
            )
            .unwrap();
        let id = layer.id;
        assert!(history.append(&mut document.pages, 0, None, layer, &mut Unmeasured));
        id
    });
    let red = Property::Paint(crate::history::PaintSlot {
        list: crate::history::PaintList::Fills,
        index: 0,
        held: Some((RED, crate::compose::Blend::Normal, true)),
    });
    assert!(history.set(&mut document.pages, 0, squares[1], &red, &mut Unmeasured));
    let grouping = document.combine(0, &squares, BooleanOp::Union).unwrap();
    let id = grouping.id();
    assert!(history.group(&mut document.pages, 0, grouping, &mut Unmeasured));
    assert_eq!(held(&document, id).fills[0].representative(), RED);
}
