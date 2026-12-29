use super::*;
use crate::{document::Page, history::History, layout::Unmeasured};

/// The ids of a page's layers, outermost first.
fn ids(layers: &[Layer]) -> Vec<u32> {
    layers
        .iter()
        .flat_map(|layer| std::iter::once(layer.id).chain(ids(&layer.children)))
        .collect()
}

#[test]
fn a_copy_stands_after_its_layer_until_undone() {
    let mut frame = Layer::for_test(1);
    frame.children = vec![Layer::for_test(2), Layer::for_test(3)];
    let mut pages = [Page::for_test(vec![frame])];
    let mut history = History::default();

    assert!(history.insert(&mut pages, 0, 2, Layer::for_test(4), &mut Unmeasured));
    assert_eq!(ids(&pages[0].layers), [1, 2, 4, 3]);
    assert!(history.restructured());

    assert_eq!(history.undo(&mut pages), Some((0, 4)));
    assert_eq!(ids(&pages[0].layers), [1, 2, 3]);
    assert_eq!(history.removed().count(), 1);

    history.redo(&mut pages);
    assert_eq!(ids(&pages[0].layers), [1, 2, 4, 3]);
    assert_eq!(history.removed().count(), 0);
}
