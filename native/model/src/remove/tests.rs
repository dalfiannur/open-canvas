use super::*;
use crate::{
    history::Property,
    layout::{Across, Direction, Justify, Stack, Unmeasured},
};

fn layer(id: u32, x: f64, width: f64, children: Vec<Layer>) -> Layer {
    let mut layer = Layer::for_test(id);
    layer.transform.tx = x;
    layer.size = [width, 10.0];
    layer.children = children;
    layer
}

fn row() -> Box<Stack> {
    Box::new(Stack {
        direction: Direction::Horizontal,
        wrap: false,
        gap: 5.0,
        line_gap: 0.0,
        columns: Vec::new(),
        rows: Vec::new(),
        padding: [0.0; 4],
        justify: Justify::Start,
        align: Across::Start,
        spread_lines: false,
        hug: [true, false],
        strokes: None,
        counts_strokes: false,
    })
}

/// The ids of a page's layers, each with its width, outermost first.
fn shown(layers: &[Layer]) -> Vec<(u32, f64)> {
    layers
        .iter()
        .flat_map(|layer| std::iter::once((layer.id, layer.size[0])).chain(shown(&layer.children)))
        .collect()
}

#[test]
fn a_deleted_child_closes_its_hugging_row_and_undo_puts_it_back() {
    let children = vec![
        layer(2, 0.0, 10.0, Vec::new()),
        layer(3, 15.0, 20.0, Vec::new()),
        layer(4, 40.0, 30.0, Vec::new()),
    ];
    let mut frame = layer(1, 0.0, 70.0, children);
    frame.stack = Some(row());
    let mut pages = [Page::for_test(vec![frame])];
    let untouched = shown(&pages[0].layers);
    let mut history = History::default();

    assert!(history.remove(&mut pages, 0, 3, &mut Unmeasured));
    assert_eq!(shown(&pages[0].layers), [(1, 45.0), (2, 10.0), (4, 30.0)]);
    assert!((pages[0].layers[0].children[1].transform.tx - 15.0).abs() < 1e-9);
    assert!(history.restructured());

    assert_eq!(history.undo(&mut pages), Some((0, 3)));
    assert_eq!(shown(&pages[0].layers), untouched);
    assert!((pages[0].layers[0].children[2].transform.tx - 40.0).abs() < 1e-9);

    history.redo(&mut pages);
    assert_eq!(shown(&pages[0].layers), [(1, 45.0), (2, 10.0), (4, 30.0)]);
}

#[test]
fn the_last_child_takes_its_groups_with_it() {
    let inner = layer(2, 0.0, 10.0, vec![layer(3, 0.0, 10.0, Vec::new())]);
    let mut outer = layer(1, 0.0, 10.0, vec![inner]);
    outer.fits_children = true;
    outer.children[0].fits_children = true;
    let mut pages = [Page::for_test(vec![
        outer,
        layer(4, 20.0, 10.0, Vec::new()),
    ])];
    let mut history = History::default();

    assert!(history.remove(&mut pages, 0, 3, &mut Unmeasured));
    assert_eq!(shown(&pages[0].layers), [(4, 10.0)]);
    history.undo(&mut pages);
    assert_eq!(
        shown(&pages[0].layers),
        [(1, 10.0), (2, 10.0), (3, 10.0), (4, 10.0)]
    );
}

#[test]
fn a_removal_is_a_step_of_its_own() {
    let mut pages = [Page::for_test(vec![layer(1, 0.0, 10.0, Vec::new())])];
    let mut history = History::default();
    history.set(
        &mut pages,
        0,
        1,
        &Property::Position([5.0, 0.0]),
        &mut Unmeasured,
    );
    history.remove(&mut pages, 0, 1, &mut Unmeasured);
    assert!(pages[0].layers.is_empty());

    history.undo(&mut pages);
    assert!((pages[0].layers[0].transform.tx - 5.0).abs() < 1e-9);
    history.undo(&mut pages);
    assert!(pages[0].layers[0].transform.tx.abs() < 1e-9);
}
