//! Deleting the selected layer by key.

use super::*;

#[test]
fn delete_takes_the_selection_out_and_undo_and_redo_bring_it_back_and_again() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    look_at(&mut rt, id);
    let at = middle_of(&rt, id);
    click(&mut rt, at);
    assert_eq!(rt.state.selected, Some(id));

    press(&mut rt, Key::Delete);
    assert!(rt.state.current_page().unwrap().layer(id).is_none());
    assert_eq!(rt.state.selected, None);
    assert!(rt.state.tree.get_mut(&id.to_string()).is_none());
    assert!(rt.state.unsaved);

    undo(&mut rt);
    assert!(rt.state.current_page().unwrap().layer(id).is_some());
    assert_eq!(rt.state.selected, Some(id));
    assert!(rt.state.tree.is_selected(&id.to_string()));

    redo(&mut rt);
    assert!(rt.state.current_page().unwrap().layer(id).is_none());
    assert_eq!(rt.state.selected, None);
}

#[test]
fn backspace_in_a_field_edits_the_field_and_not_the_layers() {
    let mut rt = opened();
    let id = layer_id(&rt.state, HEADLINE);
    rt.state.select(Some(id));
    settle(&mut rt);
    rt.click("name");
    press(&mut rt, Key::Backspace);
    assert!(rt.state.current_page().unwrap().layer(id).is_some());
}

#[test]
fn a_layer_inside_an_instance_is_kept_and_the_window_says_why() {
    let mut rt = opened();
    let inside = |layers: &[Layer]| {
        fn walk(layers: &[Layer]) -> Option<u32> {
            layers.iter().find_map(|layer| {
                if layer.in_instance {
                    Some(layer.id)
                } else {
                    walk(&layer.children)
                }
            })
        }
        walk(layers).unwrap()
    };
    let id = inside(&rt.state.current_page().unwrap().layers);
    rt.state.select(Some(id));
    press(&mut rt, Key::Backspace);
    assert!(rt.state.current_page().unwrap().layer(id).is_some());
    assert!(rt.state.notice.as_ref().unwrap().contains("instance"));
    assert!(!rt.state.unsaved);

    press(&mut rt, Key::Escape);
    assert_eq!(rt.state.notice, None);
}
