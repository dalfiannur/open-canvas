//! Drawing lines, polygons, and stars, and setting their numbers.

use open_pencil_native_model::{document::Layer, regular::Regular};

use super::{clicking::later, resize::handle_of, *};

fn chosen(rt: &Runtime<Editor>) -> &Layer {
    layer(&rt.state, rt.state.selected().unwrap())
}

/// A point of the canvas above the page's frame, `x` and `y` from its corner.
fn clear(rt: &Runtime<Editor>, x: f32, y: f32) -> [f32; 2] {
    let [left, top] = canvas_corner(rt);
    [left + x, top + y]
}

/// The turn of a layer, clockwise in degrees.
fn turn(layer: &Layer) -> f64 {
    layer.transform.b.atan2(layer.transform.a).to_degrees()
}

/// Picks a shape tool from the toolbar's menu of them.
fn pick_shape(rt: &mut Runtime<Editor>, name: &str) {
    rt.click("Shape tools");
    settle(rt);
    rt.click(name);
    settle(rt);
}

#[test]
fn a_line_is_drawn_from_end_to_end_and_taken_hold_of_on_its_stroke() {
    let mut rt = opened();
    let zoom = f64::from(rt.state.view.zoom);
    press(&mut rt, Key::Text("l".into()));
    let from = clear(&rt, 40.0, 30.0);
    drag(&mut rt, from, [120.0, 40.0]);

    let line = chosen(&rt);
    assert_eq!(line.regular, Some(Regular::Line));
    assert!(line.fills.is_empty() && line.strokes.len() == 1);
    let length = 120.0_f64.hypot(40.0) / zoom;
    assert!((line.size[0] - length).abs() <= 1.0, "{:?}", line.size);
    assert!((turn(line) - (40.0_f64 / 120.0).atan().to_degrees()).abs() < 0.5);
    let id = line.id;

    press(&mut rt, Key::Escape);
    // Half way along it, and then inside its box but well off it.
    click(&mut rt, [from[0] + 60.0, from[1] + 20.0]);
    assert_eq!(rt.state.selected(), Some(id));
    later(&mut rt, 2.0);
    click(&mut rt, [from[0] + 100.0, from[1] + 5.0]);
    assert_ne!(rt.state.selected(), Some(id));
}

#[test]
fn shift_holds_a_line_to_an_eighth_of_a_turn_and_a_handle_lengthens_it() {
    let mut rt = opened();
    press(&mut rt, Key::Text("l".into()));
    let [x, y] = clear(&rt, 40.0, 60.0);
    rt.pointer_down(x, y);
    rt.physical_input(PhysicalInput::Modifiers(Mods {
        shift: true,
        ..Mods::NONE
    }));
    rt.pointer_move(x + 100.0, y + 8.0);
    rt.pointer_up(x + 100.0, y + 8.0);
    rt.physical_input(PhysicalInput::Modifiers(Mods::NONE));
    settle(&mut rt);
    let id = rt.state.selected().unwrap();
    assert!(turn(chosen(&rt)).abs() < 1e-6);
    let held = chosen(&rt).size;

    let end = handle_of(&rt, id, [1, -1]);
    drag_freely(&mut rt, end, [55.0, 0.0]);
    let size = chosen(&rt).size;
    assert!(size[0] > held[0] + 90.0 && size[1].abs() < 1e-9, "{size:?}");
}

#[test]
fn a_polygon_and_a_star_are_made_from_the_toolbar_and_recounted() {
    let mut rt = opened();
    pick_shape(&mut rt, "Polygon");
    let at = clear(&rt, 40.0, 30.0);
    click(&mut rt, at);
    assert_eq!(chosen(&rt).regular, Some(Regular::Polygon { sides: 3 }));
    enter(&mut rt, "count", "6");
    assert_eq!(chosen(&rt).regular, Some(Regular::Polygon { sides: 6 }));
    // Six corners, and back.
    assert_eq!(chosen(&rt).outlines[0].commands.len(), 7);

    pick_shape(&mut rt, "Star");
    let at = clear(&rt, 300.0, 30.0);
    click(&mut rt, at);
    let star = rt.state.selected().unwrap();
    enter(&mut rt, "ratio", "60");
    assert_eq!(
        chosen(&rt).regular,
        Some(Regular::Star {
            points: 5,
            inner: 0.6
        })
    );
    let at = middle_of(&rt, star);
    click(&mut rt, at);
    undo(&mut rt);
    assert_ne!(
        chosen(&rt).regular,
        Some(Regular::Star {
            points: 5,
            inner: 0.6
        })
    );
}
