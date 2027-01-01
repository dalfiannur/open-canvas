//! Boolean operations by key and from the panel's header.

use open_pencil_native_model::{boolean::BooleanOp, create::NewLayer, layout::Unmeasured};

use super::*;

/// Two overlapping squares of side 100 on the page, selected.
pub(super) fn squares(rt: &mut Runtime<Editor>) -> Vec<u32> {
    let editor = &mut rt.state;
    let document = editor.document.as_mut().unwrap();
    let ids: Vec<u32> = [[7000.0, 0.0], [7050.0, 50.0]]
        .into_iter()
        .map(|origin| {
            let layer = document
                .create(
                    editor.page,
                    None,
                    NewLayer::Rectangle,
                    origin,
                    Some([100.0, 100.0]),
                    &mut Unmeasured,
                )
                .unwrap();
            let id = layer.id;
            assert!(editor.history.append(
                &mut document.pages,
                editor.page,
                None,
                layer,
                &mut Unmeasured
            ));
            id
        })
        .collect();
    editor.choose(ids.clone());
    rt.invalidate();
    settle(rt);
    ids
}

#[test]
fn a_selection_is_combined_changed_and_taken_apart() {
    let mut rt = opened();
    let ids = squares(&mut rt);
    rt.key(KeyEvent {
        key: Key::Text("S".to_owned()),
        mods: Mods {
            alt: true,
            shift: true,
            ..Mods::NONE
        },
    });
    settle(&mut rt);
    assert_eq!(rt.state.notice, None);
    let id = rt.state.selected().unwrap();
    let held = layer(&rt.state, id);
    assert_eq!(held.boolean, Some(BooleanOp::Subtract));
    assert_eq!(held.size, [100.0, 100.0]);
    assert_eq!(held.children.len(), 2);

    rt.click("Boolean groups");
    settle(&mut rt);
    rt.click("boolean-Union");
    settle(&mut rt);
    let held = layer(&rt.state, id);
    assert_eq!(held.boolean, Some(BooleanOp::Union));
    assert_eq!(held.size, [150.0, 150.0]);

    shortcut(&mut rt, 'g', true);
    assert_eq!(rt.state.notice, None);
    assert!(rt.state.current_page().unwrap().layer(id).is_none());
    assert_eq!(rt.state.selection, ids);
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).boolean, Some(BooleanOp::Union));
    undo(&mut rt);
    assert_eq!(layer(&rt.state, id).boolean, Some(BooleanOp::Subtract));
    assert_eq!(layer(&rt.state, id).size, [100.0, 100.0]);
    undo(&mut rt);
    assert!(rt.state.current_page().unwrap().layer(id).is_none());
}

#[test]
fn ctrl_e_flattens_and_the_boolean_menu_offers_it() {
    let mut rt = opened();
    let ids = squares(&mut rt);

    shortcut(&mut rt, 'e', false);
    assert_eq!(rt.state.notice, None);
    let vector = rt.state.selected().unwrap();
    assert_eq!(layer(&rt.state, vector).kind, "Vector");
    assert_eq!(layer(&rt.state, vector).size, [150.0, 150.0]);
    assert!(rt.state.current_page().unwrap().layer(ids[0]).is_none());
    undo(&mut rt);
    assert!(rt.state.current_page().unwrap().layer(vector).is_none());
    assert!(rt.state.current_page().unwrap().layer(ids[0]).is_some());

    rt.state.choose(ids.clone());
    rt.invalidate();
    settle(&mut rt);
    rt.click("Boolean groups");
    settle(&mut rt);
    rt.click("boolean-Flatten");
    settle(&mut rt);
    let vector = rt.state.selected().unwrap();
    assert_eq!(layer(&rt.state, vector).kind, "Vector");
}
