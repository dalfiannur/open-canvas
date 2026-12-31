//! Exporting to PNG files. The pictures are rendered for real, on a graphics device of their own.

use image::RgbaImage;

use super::*;

/// The fill of a new shape, `#d9d9d9`, opaque.
const GRAY: [u8; 4] = [217, 217, 217, 255];

/// A folder of the test's own, emptied before and removed after.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let folder = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target/test-exports")
            .join(format!("{name}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        Self(folder)
    }

    fn files(&self) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(&self.0)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    fn picture(&self, name: &str) -> RgbaImage {
        image::open(self.0.join(name)).unwrap().to_rgba8()
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

/// A window with a new 100 point square of the tool on `key` selected, above the design.
fn with_new(key: &str) -> (Runtime<Editor>, u32) {
    let mut rt = opened();
    let [left, top] = canvas_corner(&rt);
    press(&mut rt, Key::Text(key.into()));
    click(&mut rt, [left + 40.0, top + 40.0]);
    let id = rt.state.selected().unwrap();
    (rt, id)
}

fn export(rt: &mut Runtime<Editor>, folder: &Folder) {
    rt.state.export_into(&folder.0);
    rt.state.finish_export();
    rt.invalidate();
    settle(rt);
    assert_eq!(rt.state.error, None);
}

/// Picks `scale` in the menu of the export row at `row`.
fn scale(rt: &mut Runtime<Editor>, row: usize, scale: &str) {
    rt.click(&format!("export-scale-{row}"));
    settle(rt);
    rt.click(scale);
    settle(rt);
}

fn add_row(rt: &mut Runtime<Editor>) {
    rt.click("Add export");
    settle(rt);
}

#[test]
fn a_layer_is_exported_at_each_scale_set_for_it() {
    let folder = Folder::new("scales");
    let (mut rt, id) = with_new("r");
    let name = layer(&rt.state, id).name.clone();
    add_row(&mut rt);
    add_row(&mut rt);
    // The second row starts at twice the size; the first is set to thrice.
    scale(&mut rt, 0, "3x");
    export(&mut rt, &folder);

    let [double, triple] = [format!("{name}@2x.png"), format!("{name}@3x.png")];
    assert_eq!(folder.files(), [double.clone(), triple.clone()]);
    assert_eq!(folder.picture(&double).dimensions(), (200, 200));
    let picture = folder.picture(&triple);
    assert_eq!(picture.dimensions(), (300, 300));
    // The layer alone, to its edges: nothing of the canvas or the page behind it.
    assert!(picture.pixels().all(|pixel| pixel.0 == GRAY));
}

#[test]
fn an_export_is_clear_around_the_shape_and_takes_no_file_already_there() {
    let folder = Folder::new("clear");
    let (mut rt, id) = with_new("o");
    let name = format!("{}.png", layer(&rt.state, id).name);
    fs::write(folder.0.join(&name), "kept").unwrap();
    export(&mut rt, &folder);

    assert_eq!(fs::read_to_string(folder.0.join(&name)).unwrap(), "kept");
    let picture = folder.picture(&name.replace(".png", " (2).png"));
    assert_eq!(picture.dimensions(), (100, 100));
    assert_eq!(picture.get_pixel(0, 0).0[3], 0);
    assert_eq!(picture.get_pixel(50, 50).0, GRAY);
}

#[test]
fn a_shadow_widens_the_picture_to_where_it_falls() {
    let folder = Folder::new("shadow");
    let (mut rt, id) = with_new("r");
    let name = format!("{}.png", layer(&rt.state, id).name);
    // A new drop shadow falls 4 down and spreads 4.
    rt.click("Add Effect");
    settle(&mut rt);
    export(&mut rt, &folder);

    let picture = folder.picture(&name);
    assert_eq!(picture.dimensions(), (108, 108));
    assert_eq!(picture.get_pixel(54, 50).0, GRAY);
    // Below the square is the shadow alone: black, and see-through.
    let [r, g, b, a] = picture.get_pixel(54, 101).0;
    assert!(a > 0 && a < 255 && r.max(g).max(b) < 40, "{r} {g} {b} {a}");
}

#[test]
fn with_nothing_selected_the_page_is_exported_whole() {
    let folder = Folder::new("page");
    let mut rt = opened();
    // Under the file's styles.
    scroll_down(&mut rt);
    add_row(&mut rt);
    scroll_down(&mut rt);
    scale(&mut rt, 0, "0.5x");
    export(&mut rt, &folder);

    assert_eq!(folder.files(), ["Page 1@0.5x.png"]);
    // The page's frames clip, so the picture is what their boxes span.
    let page = rt.state.current_page().unwrap();
    let boxes = page
        .layers
        .iter()
        .map(|layer| {
            let [x, y] = [layer.transform.tx, layer.transform.ty];
            [x, y, x + layer.size[0], y + layer.size[1]]
        })
        .reduce(|[l, t, r, b], [x, y, right, bottom]| {
            [l.min(x), t.min(y), r.max(right), b.max(bottom)]
        })
        .unwrap();
    let [width, height] = folder.picture("Page 1@0.5x.png").dimensions().into();
    assert!((f64::from(width) - (boxes[2] - boxes[0]) / 2.0).abs() <= 1.0);
    assert!((f64::from(height) - (boxes[3] - boxes[1]) / 2.0).abs() <= 1.0);
}

#[test]
fn removing_the_last_row_takes_the_export_button_away() {
    let (mut rt, _) = with_new("r");
    assert!(rt.find("export").is_none());
    add_row(&mut rt);
    assert!(rt.find("export").is_some());
    rt.click("Remove export 0");
    settle(&mut rt);
    assert!(rt.find("export").is_none());
}
