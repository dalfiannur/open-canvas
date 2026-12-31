//! Selecting several layers, and what is done to them at once.

use open_pencil_native_model::layout::flow_of;
use rune::PhysicalInput;

use super::{layout::order, *};

/// Two of the frame's own children whose middles are theirs, which nothing places.
fn two_free(rt: &Runtime<Editor>) -> [u32; 2] {
    let page = rt.state.current_page().unwrap();
    let found: Vec<u32> = page.layers[0]
        .children
        .iter()
        .filter(|layer| {
            let (_, world) = page.with_world(layer.id).unwrap();
            let (x, y) = world.apply(layer.size[0] / 2.0, layer.size[1] / 2.0);
            flow_of(page, layer.id).is_none()
                && hit_test(page, [x, y]).is_some_and(|hit| layer.find(hit).is_some())
        })
        .map(|layer| layer.id)
        .collect();
    [found[found.len() - 2], found[found.len() - 1]]
}

/// Two layers with nothing inside them that are on top at their middles.
fn two_leaves(rt: &Runtime<Editor>) -> [u32; 2] {
    fn walk(rt: &Runtime<Editor>, layers: &[Layer], found: &mut Vec<u32>) {
        let page = rt.state.current_page().unwrap();
        for layer in layers {
            let (_, world) = page.with_world(layer.id).unwrap();
            let (x, y) = world.apply(layer.size[0] / 2.0, layer.size[1] / 2.0);
            if layer.children.is_empty() && hit_test(page, [x, y]) == Some(layer.id) {
                found.push(layer.id);
            }
            walk(rt, &layer.children, found);
        }
    }
    let mut found = Vec::new();
    walk(rt, &rt.state.current_page().unwrap().layers, &mut found);
    [found[0], found[1]]
}

fn hold(rt: &mut Runtime<Editor>, mods: Mods) {
    rt.physical_input(PhysicalInput::Modifiers(mods));
}

/// Adds or takes out the layer on top at a point, however deep it is.
fn shift_click(rt: &mut Runtime<Editor>, at: [f32; 2]) {
    hold(
        rt,
        Mods {
            shift: true,
            cmd: true,
            ctrl: true,
            ..Mods::NONE
        },
    );
    click(rt, at);
    hold(rt, Mods::NONE);
}

/// The window point over a page point.
#[expect(clippy::cast_possible_truncation, reason = "window points")]
fn over(rt: &Runtime<Editor>, [x, y]: [f64; 2]) -> [f32; 2] {
    let (x, y) = rt.state.view.transform(canvas_corner(rt)).apply(x, y);
    [x as f32, y as f32]
}

/// The page's own frame, with where its top left corner and size are.
fn frame(rt: &Runtime<Editor>) -> (u32, [f64; 2], [f64; 2]) {
    let frame = &rt.state.current_page().unwrap().layers[0];
    (
        frame.id,
        [frame.transform.tx, frame.transform.ty],
        frame.size,
    )
}

#[test]
fn shift_click_adds_layers_to_the_selection_and_takes_them_out() {
    let mut rt = opened();
    let [a, b] = two_leaves(&rt);
    let at_a = middle_of(&rt, a);
    let at_b = middle_of(&rt, b);

    reach(&mut rt, at_a);
    shift_click(&mut rt, at_b);
    assert_eq!(rt.state.selection, [a, b]);
    assert!(rt.state.tree.is_selected(&a.to_string()));
    assert!(rt.state.tree.is_selected(&b.to_string()));

    shift_click(&mut rt, at_a);
    assert_eq!(rt.state.selection, [b]);
    assert!(!rt.state.tree.is_selected(&a.to_string()));
}

#[test]
fn a_box_from_off_the_page_takes_the_frame_whole_or_what_of_it_the_box_crosses() {
    let mut rt = opened();
    let (id, [x, y], [width, height]) = frame(&rt);
    let children = order(&rt.state, id);
    let pan = rt.state.view.pan;

    let from = over(&rt, [x - 20.0, y - 20.0]);
    let to = over(&rt, [x + width + 20.0, y + height + 20.0]);
    drag(&mut rt, from, [to[0] - from[0], to[1] - from[1]]);
    assert_eq!(rt.state.selection, [id]);

    // Farther off: just outside a corner of the selected frame a drag turns it.
    let from = over(&rt, [x - 60.0, y - 60.0]);
    let to = over(&rt, [x + width - 1.0, y + height - 1.0]);
    drag(&mut rt, from, [to[0] - from[0], to[1] - from[1]]);
    assert!(rt.state.selection.len() > 1);
    assert!(rt.state.selection.iter().all(|one| children.contains(one)));
    // A box selects; it does not move the view or a layer.
    assert_eq!(rt.state.view.pan.map(f32::to_bits), pan.map(f32::to_bits));
    assert!(!rt.state.unsaved);
}

#[test]
fn a_box_from_the_bare_frame_selects_in_it_and_a_click_there_selects_the_frame() {
    let mut rt = opened();
    let (id, [x, y], [width, height]) = frame(&rt);
    // A point of the frame where nothing else is.
    let point = (0..40)
        .flat_map(|row| (0..40).map(move |column| [column, row]))
        .map(|[column, row]| {
            let along = |cell: i32, length: f64| (f64::from(cell) + 0.5) * length / 40.0;
            [x + along(column, width), y + along(row, height)]
        })
        .find(|&point| hit_test(rt.state.current_page().unwrap(), point) == Some(id))
        .unwrap();
    let bare = over(&rt, point);
    let to = over(&rt, [x + width / 2.0, y + height / 2.0]);
    drag(&mut rt, bare, [to[0] - bare[0], to[1] - bare[1]]);
    assert!(!rt.state.selection.is_empty());
    assert!(!rt.state.selection.contains(&id));
    assert!(!rt.state.unsaved);

    click(&mut rt, bare);
    assert_eq!(rt.state.selected(), Some(id));
}

#[test]
fn ctrl_click_in_the_tree_adds_to_the_selection_and_ctrl_a_takes_every_sibling() {
    let mut rt = opened();
    let (id, ..) = frame(&rt);
    let children = order(&rt.state, id);
    let [a, b] = two_free(&rt);
    let at = middle_of(&rt, a);
    click(&mut rt, at);
    // Show both rows.
    rt.state.choose(vec![a, b]);
    rt.state.tree.expand_to(&a.to_string());
    rt.state.tree.expand_to(&b.to_string());
    rt.state.choose(vec![a]);
    rt.state.tree.select(&a.to_string());
    settle(&mut rt);

    hold(
        &mut rt,
        Mods {
            cmd: true,
            ctrl: true,
            ..Mods::NONE
        },
    );
    rt.click(&b.to_string());
    settle(&mut rt);
    hold(&mut rt, Mods::NONE);
    let mut chosen = rt.state.selection.clone();
    chosen.sort_unstable();
    let mut wanted = vec![a, b];
    wanted.sort_unstable();
    assert_eq!(chosen, wanted);

    // With the tree holding the keys.
    shortcut(&mut rt, 'a', false);
    let mut chosen = rt.state.selection.clone();
    chosen.sort_unstable();
    let mut siblings = children;
    siblings.sort_unstable();
    assert_eq!(chosen, siblings);
    assert_eq!(rt.state.tree.selected().count(), chosen.len());
}

#[test]
fn selected_layers_are_moved_duplicated_and_deleted_at_once() {
    let mut rt = opened();
    let [a, b] = two_free(&rt);
    let [at_a, at_b] = [position(&rt.state, a), position(&rt.state, b)];
    rt.state.choose(vec![a, b]);
    settle(&mut rt);

    let from = middle_of(&rt, a);
    let zoom = f64::from(rt.state.view.zoom);
    drag_freely(&mut rt, from, [30.0, 20.0]);
    let moved = |[x, y]: [f64; 2]| [x + 30.0 / zoom, y + 20.0 / zoom];
    assert_near(position(&rt.state, a), moved(at_a));
    assert_near(position(&rt.state, b), moved(at_b));
    assert_eq!(rt.state.selection, [a, b]);
    undo(&mut rt);
    assert_near(position(&rt.state, a), at_a);
    assert_near(position(&rt.state, b), at_b);

    shortcut(&mut rt, 'd', false);
    let copies = rt.state.selection.clone();
    assert_eq!(copies.len(), 2);
    assert!(copies.iter().all(|copy| *copy != a && *copy != b));
    undo(&mut rt);
    let page = rt.state.current_page().unwrap();
    assert!(copies.iter().all(|&copy| page.layer(copy).is_none()));

    rt.state.choose(vec![a, b]);
    press(&mut rt, Key::Delete);
    let page = rt.state.current_page().unwrap();
    assert!(page.layer(a).is_none() && page.layer(b).is_none());
    assert_eq!(rt.state.selection, [0u32; 0]);
    undo(&mut rt);
    assert_eq!(rt.state.selection, [a, b]);
}
