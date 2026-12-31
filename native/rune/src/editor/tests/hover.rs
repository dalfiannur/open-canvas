//! What resting the pointer on the canvas outlines: what a click there would select.

use rune::Shape;

use super::*;

fn point_at(rt: &mut Runtime<Editor>, [x, y]: [f32; 2]) {
    rt.pointer_move(x, y);
    settle(rt);
}

/// The canvas's point over the headline word, and the layers from the page's frame down to it.
fn over_the_word(rt: &mut Runtime<Editor>) -> ([f32; 2], Vec<u32>) {
    let word = layer_id(&rt.state, HEADLINE);
    look_at(rt, word);
    let page = rt.state.current_page().unwrap();
    let mut way = vec![word];
    while let Some(parent) = page.parent_of(way[0]) {
        way.insert(0, parent.id);
    }
    (middle_of(rt, word), way)
}

#[test]
fn what_a_click_would_select_is_outlined() {
    let mut rt = opened();
    let (at, way) = over_the_word(&mut rt);
    let word = *way.last().unwrap();

    point_at(&mut rt, at);
    assert_eq!(rt.state.hovered, Some(way[1]));
    let around_the_frame = rt.state.hover_outline.get();
    assert_ne!(around_the_frame, Shape::new());
    commanding(&mut rt, |rt| point_at(rt, [at[0] + 1.0, at[1]]));
    assert_eq!(rt.state.hovered, Some(word));
    assert_ne!(rt.state.hover_outline.get(), around_the_frame);

    point_at(&mut rt, at);
    click(&mut rt, at);
    assert_eq!(rt.state.selected(), Some(way[1]));
    // The selection's own outline is enough.
    point_at(&mut rt, [at[0] + 1.0, at[1]]);
    assert_eq!(rt.state.hover_outline.get(), Shape::new());
}

#[test]
fn leaving_the_canvas_takes_the_outline_away() {
    let mut rt = opened();
    let (at, _) = over_the_word(&mut rt);
    point_at(&mut rt, at);
    assert_ne!(rt.state.hover_outline.get(), Shape::new());

    // Onto the sidebar beside the canvas.
    point_at(&mut rt, [100.0, at[1]]);
    assert_eq!(rt.state.hovered, None);
    assert_eq!(rt.state.hover_outline.get(), Shape::new());
}

#[test]
fn a_tool_or_a_handle_outlines_nothing() {
    let mut rt = opened();
    let (at, way) = over_the_word(&mut rt);
    let word = *way.last().unwrap();

    press(&mut rt, Key::Text("r".into()));
    point_at(&mut rt, at);
    assert_eq!(rt.state.hovered, None);
    press(&mut rt, Key::Escape);

    rt.state.choose(vec![word]);
    settle(&mut rt);
    let (layer, to_page) = rt.state.current_page().unwrap().with_world(word).unwrap();
    let (x, y) = to_page.apply(layer.size[0], layer.size[1]);
    let (x, y) = rt.state.view.transform(canvas_corner(&rt)).apply(x, y);
    #[expect(clippy::cast_possible_truncation, reason = "window points")]
    let corner = [x as f32, y as f32];
    point_at(&mut rt, corner);
    assert_eq!(rt.state.hovered, None);
}
