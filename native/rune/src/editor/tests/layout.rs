//! What edits in auto layout do.

use open_pencil_native_model::{history::Property, layout::Direction};

use super::*;

/// The first layer of the shown page that `wanted` takes, given its parent.
fn placed(editor: &Editor, wanted: impl Fn(&Layer, &Layer) -> bool) -> (u32, u32) {
    fn walk(layers: &[Layer], wanted: &dyn Fn(&Layer, &Layer) -> bool) -> Option<(u32, u32)> {
        layers.iter().find_map(|parent| {
            parent
                .children
                .iter()
                .find(|child| wanted(child, parent))
                .map(|child| (parent.id, child.id))
                .or_else(|| walk(&parent.children, wanted))
        })
    }
    walk(&editor.current_page().unwrap().layers, &wanted).unwrap()
}

/// Brings the middle of a layer to the middle of the canvas, four times its size.
fn look_at(rt: &mut Runtime<Editor>, id: u32) {
    rt.state.view.zoom = 4.0;
    let [left, top] = canvas_corner(rt);
    let [width, height] = rt.state.size;
    let [x, y] = middle_of(rt, id);
    rt.state.view.pan[0] += left + width / 2.0 - x;
    rt.state.view.pan[1] += top + height / 2.0 - y;
    settle(rt);
}

fn order(editor: &Editor, parent: u32) -> Vec<u32> {
    layer(editor, parent)
        .children
        .iter()
        .map(|child| child.id)
        .collect()
}

#[test]
fn a_drag_in_auto_layout_changes_the_layers_turn_and_not_its_place_alone() {
    let mut rt = opened();
    let page = rt.state.current_page().unwrap();
    // A row of two or more, outside instances, whose first child can be pressed.
    let (parent, id) = placed(&rt.state, |child, parent| {
        let row = parent
            .stack
            .as_ref()
            .is_some_and(|stack| stack.direction == Direction::Horizontal && !stack.wrap);
        row && !child.in_instance
            && child.children.is_empty()
            && parent.children.len() > 1
            && parent.children[0].id == child.id
            && parent
                .children
                .iter()
                .all(|c| c.visible && !c.place.absolute)
            && page.with_world(child.id).is_some_and(|(_, world)| {
                let (x, y) = world.apply(child.size[0] / 2.0, child.size[1] / 2.0);
                hit_test(page, [x, y]) == Some(child.id)
            })
    });
    let before = order(&rt.state, parent);
    let start = position(&rt.state, id);
    look_at(&mut rt, id);
    let from = middle_of(&rt, id);
    let to = middle_of(&rt, *before.last().unwrap());
    drag(&mut rt, from, [to[0] - from[0] + 8.0, 0.0]);

    let after = order(&rt.state, parent);
    assert_eq!(after.last(), Some(&id), "{before:?} {after:?}");
    assert!(position(&rt.state, id)[0] > start[0]);
    assert_eq!(rt.state.selected, Some(id));
    assert!(rt.state.tree.is_selected(&id.to_string()));

    undo(&mut rt);
    assert_eq!(order(&rt.state, parent), before);
    assert_near(position(&rt.state, id), start);
}

#[test]
fn new_characters_are_measured_with_the_fonts_and_the_stack_follows() {
    let mut rt = opened();
    // A text as wide as its characters, in a row that hugs its children.
    let (parent, id) = placed(&rt.state, |child, parent| {
        let hugs = parent.stack.as_ref().is_some_and(|stack| {
            stack.direction == Direction::Horizontal && stack.hug[0] && !stack.wrap
        });
        hugs && !child.in_instance
            && !child.place.absolute
            && child.visible
            && child.text.as_ref().is_some_and(|text| {
                text.auto_width && !text.characters.contains('\n') && text.truncation.is_none()
            })
    });
    let characters = layer(&rt.state, id)
        .text
        .as_ref()
        .unwrap()
        .characters
        .clone();
    let [width, height] = layer(&rt.state, id).size;
    let frame = layer(&rt.state, parent).size[0];

    rt.state.select(Some(id));
    let twice = format!("{characters}{characters}");
    assert!(rt.state.record(id, &Property::Characters(twice)));
    settle(&mut rt);
    let [wider, same] = layer(&rt.state, id).size;
    // The bundled Inter, on every machine, sets this within a few percent of the file's width.
    assert!((wider / width - 2.0).abs() < 0.05, "{width} to {wider}");
    assert!((same - height).abs() <= 1.0, "{height} to {same}");
    assert_near([layer(&rt.state, parent).size[0] - frame], [wider - width]);

    undo(&mut rt);
    assert_near(layer(&rt.state, id).size, [width, height]);
    assert_near([layer(&rt.state, parent).size[0]], [frame]);
}
