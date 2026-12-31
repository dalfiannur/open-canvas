//! Turning and mirroring the selection: by the panel, the keys, and a drag outside a corner.

use image::RgbaImage;
use open_pencil_native_model::{document::Affine, turn::angle};

use super::{resize::handle_of, *};

/// A window with a new layer of the tool on `key`, drawn from and by these window points above
/// the design.
fn drawn(key: &str, from: [f32; 2], by: [f32; 2]) -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    let id = draw(&mut rt, key, from, by);
    (rt, id)
}

fn draw(rt: &mut Runtime<Editor>, key: &str, [x, y]: [f32; 2], by: [f32; 2]) -> u32 {
    let [left, top] = canvas_corner(rt);
    press(rt, Key::Text(key.into()));
    drag_freely(rt, [left + x, top + y], by);
    // A new text is typed in until it is left.
    if key == "t" {
        press(rt, Key::Escape);
    }
    rt.state.selected().unwrap()
}

fn transform(rt: &Runtime<Editor>, id: u32) -> Affine {
    layer(&rt.state, id).transform
}

/// The page point of the middle of a layer.
fn middle(rt: &Runtime<Editor>, id: u32) -> [f64; 2] {
    let (layer, world) = rt.state.current_page().unwrap().with_world(id).unwrap();
    let (x, y) = world.apply(layer.size[0] / 2.0, layer.size[1] / 2.0);
    [x, y]
}

fn assert_angle(rt: &Runtime<Editor>, id: u32, degrees: f64) {
    let turned = angle(&transform(rt, id));
    // Half a turn either way is the same.
    let apart = (turned - degrees + 180.0).rem_euclid(360.0) - 180.0;
    assert!(apart.abs() < 0.5, "{turned} != {degrees}");
}

#[test]
fn a_typed_angle_turns_the_layer_about_its_middle() {
    let (mut rt, id) = drawn("r", [40.0, 20.0], [120.0, 60.0]);
    let held = transform(&rt, id);
    let middle_before = middle(&rt, id);
    enter(&mut rt, "rotation", "30");
    assert_angle(&rt, id, 30.0);
    assert_near(middle(&rt, id), middle_before);

    undo(&mut rt);
    assert_eq!(transform(&rt, id), held);
}

#[test]
fn the_buttons_and_keys_flip_and_turn_the_selection() {
    let (mut rt, id) = drawn("r", [40.0, 20.0], [120.0, 60.0]);
    let held = transform(&rt, id);

    rt.click("Rotate 90\u{b0}");
    settle(&mut rt);
    // Clockwise.
    assert_angle(&rt, id, -90.0);
    undo(&mut rt);

    rt.click("Flip horizontal");
    settle(&mut rt);
    assert!(transform(&rt, id).a < 0.0);
    // The same side of the box again.
    shift(&mut rt, "H");
    assert_eq!(transform(&rt, id), held);

    shift(&mut rt, "V");
    assert!(transform(&rt, id).d < 0.0);
    undo(&mut rt);
    assert_eq!(transform(&rt, id), held);
}

fn shift(rt: &mut Runtime<Editor>, key: &str) {
    rt.key(KeyEvent {
        key: Key::Text(key.into()),
        mods: Mods {
            shift: true,
            ..Mods::NONE
        },
    });
    settle(rt);
}

#[test]
fn a_drag_outside_a_corner_turns_the_layer_in_one_step() {
    let (mut rt, id) = drawn("r", [200.0, 60.0], [100.0, 60.0]);
    let held = transform(&rt, id);
    let middle_before = middle(&rt, id);
    let [x, y] = handle_of(&rt, id, [1, -1]);
    let centre = {
        let [left, top] = handle_of(&rt, id, [-1, -1]);
        let [right, bottom] = handle_of(&rt, id, [1, 1]);
        [f32::midpoint(left, right), f32::midpoint(top, bottom)]
    };
    // From just past the top right corner a quarter round, against the clock.
    let from = [x + 12.0, y - 12.0];
    let [dx, dy] = [from[0] - centre[0], from[1] - centre[1]];
    let to = [centre[0] + dy, centre[1] - dx];
    commanding(&mut rt, |rt| {
        drag(rt, from, [to[0] - from[0], to[1] - from[1]]);
    });

    assert_angle(&rt, id, 90.0);
    assert_near(middle(&rt, id), middle_before);
    assert_eq!(rt.state.selected(), Some(id));
    undo(&mut rt);
    assert_eq!(transform(&rt, id), held);
}

/// The selected layer as it is exported.
fn picture(rt: &mut Runtime<Editor>, name: &str) -> RgbaImage {
    let folder = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("target/test-exports")
        .join(format!("turned-{name}-{}", std::process::id()));
    fs::create_dir_all(&folder).unwrap();
    rt.state.export_into(&folder);
    rt.state.finish_export();
    assert_eq!(rt.state.error, None);
    let file = fs::read_dir(&folder).unwrap().next().unwrap().unwrap();
    let picture = image::open(file.path()).unwrap().to_rgba8();
    fs::remove_dir_all(&folder).unwrap();
    picture
}

#[test]
fn a_turned_text_is_drawn_on_its_side() {
    let (mut rt, id) = drawn("t", [40.0, 20.0], [300.0, 40.0]);
    rt.state.edit_characters("HHHHHHHHHHHHHHHHHHHH");
    rt.invalidate();
    settle(&mut rt);
    let [width, height] = layer(&rt.state, id).size;
    assert!(width > 4.0 * height);
    rt.click("Rotate 90\u{b0}");
    settle(&mut rt);

    let picture = picture(&mut rt, "text");
    assert!(picture.height() > 4 * picture.width());
    // The line of letters runs down the right side; upright, it would run across.
    let ink = picture
        .enumerate_pixels()
        .filter(|(_, _, pixel)| pixel.0[3] > 128)
        .fold(
            [u32::MAX, u32::MAX, 0, 0],
            |[left, top, right, bottom], (x, y, _)| {
                [left.min(x), top.min(y), right.max(x), bottom.max(y)]
            },
        );
    let [left, top, right, bottom] = ink;
    assert!(bottom - top > 6 * (right - left), "{ink:?}");
    assert!(left > picture.width() / 2, "{ink:?}");
}

#[test]
fn a_turned_frame_still_clips_what_it_holds() {
    let (mut rt, frame) = drawn("f", [40.0, 20.0], [200.0, 200.0]);
    assert!(layer(&rt.state, frame).clips);
    // A rectangle from inside the frame to far past its lower right corner.
    draw(&mut rt, "r", [60.0, 40.0], [600.0, 600.0]);
    rt.state.choose(vec![frame]);
    rt.invalidate();
    settle(&mut rt);
    enter(&mut rt, "rotation", "45");

    let picture = picture(&mut rt, "clip");
    let [width, height] = [picture.width(), picture.height()];
    // The frame stands as a diamond: the corners of its box are outside it.
    for [x, y] in [
        [4, 4],
        [width - 5, 4],
        [4, height - 5],
        [width - 5, height - 5],
    ] {
        assert_eq!(picture.get_pixel(x, y).0[3], 0, "at {x}, {y}");
    }
    assert_eq!(picture.get_pixel(width / 2, height / 2).0[3], 255);
}

#[test]
fn a_layer_inside_an_instance_keeps_its_turn_and_the_window_says_so() {
    let mut rt = opened();
    let page = rt.state.current_page().unwrap();
    let inside = page.layers[0]
        .children
        .iter()
        .find(|layer| layer.kind == "Instance")
        .and_then(|instance| instance.children.first())
        .unwrap()
        .id;
    let held = transform(&rt, inside);
    rt.state.select(Some(inside));
    rt.invalidate();
    settle(&mut rt);
    shift(&mut rt, "H");
    assert_eq!(transform(&rt, inside), held);
    assert!(rt.state.notice.is_some());
    assert!(!rt.state.unsaved);
}
