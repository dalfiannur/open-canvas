//! Layout guides and grid styles, through a save and back.

use super::{
    removed::{same, saved},
    *,
};
use crate::{
    create::NewLayer,
    grids::{ADDED_GRID, GridAlign, GridPattern, LayoutGrid},
    history::Property,
    layout::Unmeasured,
    styles::{StyleKind, StyleSlot},
};

fn held(document: &Document, id: u32) -> &Layer {
    document.pages[0].layer(id).unwrap()
}

/// A frame of the page, far from what it holds.
fn frame(document: &mut Document, history: &mut History, x: f64) -> u32 {
    let layer = document
        .create(
            0,
            None,
            NewLayer::Frame,
            [x, 0.0],
            Some([400.0, 300.0]),
            &mut Unmeasured,
        )
        .unwrap();
    let id = layer.id;
    assert!(history.append(&mut document.pages, 0, None, layer, &mut Unmeasured));
    id
}

fn set(document: &mut Document, history: &mut History, id: u32, grids: &[(LayoutGrid, bool)]) {
    history.seal();
    assert!(history.set(
        &mut document.pages,
        0,
        id,
        &Property::Grids(grids.to_vec()),
        &mut Unmeasured
    ));
    let read = saved(document);
    same(document, &read);
    assert_eq!(held(document, id).grids, grids);
}

#[test]
fn guides_are_added_changed_and_removed_through_a_save() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let id = frame(&mut document, &mut history, 7000.0);
    let rows = LayoutGrid {
        pattern: GridPattern::Rows,
        align: GridAlign::Max,
        count: None,
        size: 24.0,
        gutter: 8.0,
        offset: 12.0,
        color: Rgba([0.0, 0.5, 1.0, 0.25]),
    };
    set(
        &mut document,
        &mut history,
        id,
        &[(ADDED_GRID, true), (rows, false)],
    );
    // Written over the records the file now has.
    let columns = LayoutGrid {
        pattern: GridPattern::Columns,
        count: Some(12),
        ..ADDED_GRID
    };
    let wider = LayoutGrid { size: 40.0, ..rows };
    set(
        &mut document,
        &mut history,
        id,
        &[(columns, true), (wider, true)],
    );
    set(&mut document, &mut history, id, &[(wider, true)]);

    history.undo(&mut document.pages).unwrap();
    assert_eq!(held(&document, id).grids, [(columns, true), (wider, true)]);
    let read = saved(&mut document);
    same(&document, &read);
}

#[test]
fn a_grid_style_is_made_followed_edited_and_deleted() {
    let mut document = open(DESIGN);
    let mut history = History::default();
    let [first, second] = [7000.0, 8000.0].map(|x| frame(&mut document, &mut history, x));
    set(&mut document, &mut history, first, &[(ADDED_GRID, true)]);
    let guid = document
        .create_style("Guides", StyleSlot::Grid, Some((0, first)))
        .unwrap();
    history.add_style(&mut document.pages, guid);
    for id in [first, second] {
        assert!(history.link(
            &mut document.pages,
            0,
            &[id],
            StyleSlot::Grid,
            Some(guid),
            &mut Unmeasured
        ));
    }
    assert_eq!(held(&document, second).grids, [(ADDED_GRID, true)]);

    let coarse = LayoutGrid {
        size: 32.0,
        ..ADDED_GRID
    };
    let mut style = document.style(guid).unwrap().clone();
    style.grids = vec![(coarse, true)];
    history.seal();
    assert!(history.edit_style(&mut document.pages, &style, &mut Unmeasured));
    let read = saved(&mut document);
    same(&document, &read);
    let filed = read.style(guid).unwrap();
    assert_eq!((filed.kind, &filed.name[..]), (StyleKind::Grid, "Guides"));
    assert_eq!(filed.grids, [(coarse, true)]);
    for id in [first, second] {
        assert_eq!(held(&document, id).grids, [(coarse, true)]);
        assert_eq!(held(&document, id).styles.grid, Some(guid));
    }

    // Guides of a layer's own take it off its style.
    set(&mut document, &mut history, second, &[]);
    assert_eq!(held(&document, second).styles.grid, None);

    history.seal();
    style.removed = true;
    assert!(history.edit_style(&mut document.pages, &style, &mut Unmeasured));
    let read = saved(&mut document);
    same(&document, &read);
    assert_eq!(held(&document, first).styles.grid, None);
    assert_eq!(held(&document, first).grids, [(coarse, true)]);
}
