//! Using layers as masks from the keys and the panel, and taking the masks off.

use open_pencil_native_model::compose::Mask;

use super::{booleans::squares, *};

fn toggle(rt: &mut Runtime<Editor>) {
    rt.key(KeyEvent {
        key: Key::Command('m'),
        mods: Mods {
            cmd: true,
            alt: true,
            ..Mods::NONE
        },
    });
    settle(rt);
}

/// Whether the tree marks a layer's row as kept to a mask.
fn masked(editor: &Editor, id: u32) -> bool {
    editor.tree.get(&id.to_string()).unwrap().masked
}

#[test]
fn several_layers_become_a_mask_group_and_stop_being_one() {
    let mut rt = opened();
    let [lower, upper] = squares(&mut rt)[..] else {
        panic!("two squares");
    };

    toggle(&mut rt);
    assert_eq!(rt.state.notice, None);
    let group = rt.state.selected().unwrap();
    assert_eq!(layer(&rt.state, group).name, "Mask group");
    assert_eq!(layer(&rt.state, group).children.len(), 2);
    assert_eq!(layer(&rt.state, lower).mask, Some(Mask::Alpha));
    assert!(masked(&rt.state, upper) && !masked(&rt.state, lower));
    undo(&mut rt);
    assert!(rt.state.current_page().unwrap().layer(group).is_none());
    assert_eq!(layer(&rt.state, lower).mask, None);
    assert!(!masked(&rt.state, upper));
}

#[test]
fn a_layer_is_made_a_mask_and_its_kind_chosen_from_the_panel() {
    let mut rt = opened();
    let ids = squares(&mut rt);
    let lower = ids[0];
    rt.state.choose(vec![lower]);
    rt.invalidate();
    settle(&mut rt);

    rt.click("Use as mask");
    settle(&mut rt);
    assert_eq!(layer(&rt.state, lower).mask, Some(Mask::Alpha));
    assert!(masked(&rt.state, ids[1]));

    rt.click("mask-kind");
    settle(&mut rt);
    rt.click("Luminance");
    settle(&mut rt);
    assert_eq!(layer(&rt.state, lower).mask, Some(Mask::Luminance));

    rt.click("Remove mask");
    settle(&mut rt);
    assert_eq!(layer(&rt.state, lower).mask, None);
    undo(&mut rt);
    assert_eq!(layer(&rt.state, lower).mask, Some(Mask::Luminance));
}

#[test]
fn the_tree_lets_go_of_layers_when_their_mask_is_hidden_or_undone() {
    let mut rt = opened();
    let [lower, upper] = squares(&mut rt)[..] else {
        panic!("two squares");
    };
    rt.state.choose(vec![lower]);
    rt.invalidate();
    settle(&mut rt);

    toggle(&mut rt);
    assert!(masked(&rt.state, upper));
    rt.state.set_visible(lower, false);
    assert!(!masked(&rt.state, upper));
    undo(&mut rt);
    assert!(masked(&rt.state, upper));
    undo(&mut rt);
    assert_eq!(layer(&rt.state, lower).mask, None);
    assert!(!masked(&rt.state, upper));
}
