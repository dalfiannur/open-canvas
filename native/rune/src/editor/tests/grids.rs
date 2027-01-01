//! Layout guides added and set from the panel, hidden from the keys, and followed from a style.

use open_pencil_native_model::{
    grids::{ADDED_GRID, GridAlign, GridPattern},
    styles::StyleKind,
};

use super::*;

/// A window with the top frame of the design selected.
fn with_frame() -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    let id = layer_id(&rt.state, "Preview Thumbnail");
    rt.state.choose(vec![id]);
    rt.invalidate();
    settle(&mut rt);
    (rt, id)
}

fn click_settled(rt: &mut Runtime<Editor>, key: &str) {
    rt.click(key);
    settle(rt);
}

#[test]
fn a_guide_is_added_set_in_its_popover_and_taken_back() {
    let (mut rt, id) = with_frame();
    // Guides that are hidden are shown again by adding one.
    rt.state.chrome.grids_hidden = true;
    scroll_down(&mut rt);
    click_settled(&mut rt, "Add layout guide");
    assert!(!rt.state.chrome.grids_hidden);
    assert_eq!(layer(&rt.state, id).grids, [(ADDED_GRID, true)]);
    click_settled(&mut rt, "grid-pattern-1");
    let grid = layer(&rt.state, id).grids[0].0;
    assert_eq!((grid.pattern, grid.count), (GridPattern::Columns, Some(5)));
    enter(&mut rt, "grid-count", "12");
    settle(&mut rt);
    assert_eq!(layer(&rt.state, id).grids[0].0.count, Some(12));
    click_settled(&mut rt, "grid-align-1");
    click_settled(&mut rt, "grid-auto");
    let grid = layer(&rt.state, id).grids[0].0;
    assert_eq!((grid.align, grid.count), (GridAlign::Min, None));
    // Stretched columns are counted.
    click_settled(&mut rt, "grid-align-0");
    assert_eq!(layer(&rt.state, id).grids[0].0.count, Some(5));

    click_settled(&mut rt, "Hide guide 0");
    assert!(!layer(&rt.state, id).grids[0].1);
    click_settled(&mut rt, "Remove guide 0");
    assert!(layer(&rt.state, id).grids.is_empty());
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).grids.len(), 1);
}

#[test]
fn a_guide_style_is_made_of_a_frame_detached_and_edited() {
    let (mut rt, id) = with_frame();
    scroll_down(&mut rt);
    click_settled(&mut rt, "Add layout guide");
    // Closes the popover of the guide added.
    click_settled(&mut rt, "guide-0");
    click_settled(&mut rt, "Layout guide styles");
    click_settled(&mut rt, "New style");
    for character in "Guides".chars() {
        press(&mut rt, Key::Text(character.to_string()));
    }
    press(&mut rt, Key::Enter);
    assert_eq!(rt.state.notice, None);
    let guid = layer(&rt.state, id).styles.grid.expect("followed");
    let style = rt.state.document.as_ref().unwrap().style(guid).unwrap();
    assert_eq!(
        (style.kind, style.name.as_str()),
        (StyleKind::Grid, "Guides")
    );
    assert_eq!(style.grids, [(ADDED_GRID, true)]);

    click_settled(&mut rt, "Detach Layout guide style");
    assert_eq!(layer(&rt.state, id).styles.grid, None);
    assert_eq!(layer(&rt.state, id).grids, [(ADDED_GRID, true)]);
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).styles.grid, Some(guid));
}

#[test]
fn the_keys_hide_the_guides_and_show_them() {
    let mut rt = opened();
    press(&mut rt, Key::Text("v".into()));
    for hidden in [true, false] {
        rt.key(KeyEvent {
            key: Key::Text("G".into()),
            mods: Mods {
                shift: true,
                ..Mods::NONE
            },
        });
        settle(&mut rt);
        assert_eq!(rt.state.chrome.grids_hidden, hidden);
    }
}
