//! What clicking selects: a level at a time, as Figma does.

use super::*;

/// Far enough on for the next press to be a click of its own.
pub(super) fn later(rt: &mut Runtime<Editor>, at: f64) {
    rt.frame(at);
}

/// The layers from the page's own frame down to the headline word, the frame first.
fn way_down(rt: &Runtime<Editor>) -> Vec<u32> {
    let page = rt.state.current_page().unwrap();
    let mut id = layer_id(&rt.state, HEADLINE);
    let mut way = vec![id];
    while let Some(parent) = page.parent_of(id) {
        id = parent.id;
        way.push(id);
    }
    way.reverse();
    assert!(way.len() > 2, "the word is not nested");
    way
}

#[test]
fn each_second_click_goes_a_level_in_and_the_last_one_types() {
    let mut rt = opened();
    let way = way_down(&rt);
    let word = *way.last().unwrap();
    look_at(&mut rt, word);
    let at = middle_of(&rt, word);

    // The page's frame is clicked through, to what it holds.
    click(&mut rt, at);
    assert_eq!(rt.state.selected(), Some(way[1]));
    for &next in &way[2..] {
        click(&mut rt, at);
        assert_eq!(rt.state.selected(), Some(next));
        assert_eq!(rt.state.writing, None);
    }
    click(&mut rt, at);
    assert_eq!(rt.state.writing, Some(word));
}

#[test]
fn a_click_apart_from_the_last_stays_at_its_level() {
    let mut rt = opened();
    let way = way_down(&rt);
    let word = *way.last().unwrap();
    look_at(&mut rt, word);
    let at = middle_of(&rt, word);

    click(&mut rt, at);
    later(&mut rt, 2.0);
    click(&mut rt, at);
    assert_eq!(rt.state.selected(), Some(way[1]));

    // Inside, a layer beside the selected one is at its level.
    let beside = rt
        .state
        .current_page()
        .unwrap()
        .layer(way[way.len() - 2])
        .unwrap()
        .children
        .iter()
        .find(|layer| layer.id != word)
        .map(|layer| layer.id)
        .unwrap();
    rt.state.choose(vec![beside]);
    settle(&mut rt);
    later(&mut rt, 4.0);
    click(&mut rt, at);
    assert_eq!(rt.state.selected(), Some(word));
}

#[test]
fn the_command_key_reaches_the_layer_on_top() {
    let mut rt = opened();
    let way = way_down(&rt);
    let word = *way.last().unwrap();
    look_at(&mut rt, word);
    let at = middle_of(&rt, word);

    reach(&mut rt, at);
    assert_eq!(rt.state.selected(), Some(word));
    assert!(rt.state.tree.is_selected(&word.to_string()));
}

#[test]
fn a_group_is_clicked_and_dragged_as_one() {
    let mut rt = opened();
    let frame = &rt.state.current_page().unwrap().layers[0];
    let [title, logo] = ["Title + Description", "Logo"].map(|name| {
        let found = frame.children.iter().find(|layer| layer.name == name);
        found.unwrap().id
    });
    rt.state.choose(vec![title, logo]);
    settle(&mut rt);
    shortcut(&mut rt, 'g', false);
    let group = rt.state.selected().unwrap();
    press(&mut rt, Key::Escape);

    let [x, y] = position(&rt.state, group);
    let held = position(&rt.state, title);
    let word = layer_id(&rt.state, HEADLINE);
    let at = middle_of(&rt, word);
    click(&mut rt, at);
    assert_eq!(rt.state.selected(), Some(group));

    later(&mut rt, 2.0);
    let zoom = f64::from(rt.state.view.zoom);
    drag_freely(&mut rt, at, [40.0, 20.0]);
    assert_near(
        position(&rt.state, group),
        [x + 40.0 / zoom, y + 20.0 / zoom],
    );
    assert_near(position(&rt.state, title), held);
}
