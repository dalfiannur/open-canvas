//! OpenPencil's editor window drawn with Rune: so far, the canvas.
//!
//! ```sh
//! open-pencil-native-rune [design.fig]
//! ```

mod editor;
mod raster;
mod scene;

use std::path::PathBuf;

use editor::Editor;
use rune::{App, AppSpec};

const WINDOW: (f32, f32) = (1280.0, 800.0);

fn main() {
    let path = rune::extra_args().first().map(PathBuf::from);
    let spec = AppSpec {
        fonts: &[scene::INTER],
        ..AppSpec::new(
            "OpenPencil",
            WINDOW,
            || Editor::new(None, WINDOW),
            editor::view,
        )
    };
    App::new_with(spec, move || Editor::new(path.as_deref(), WINDOW))
        .app_id("io.github.dalfiannur.open-canvas-native")
        .on_key_capture(Editor::key_down)
        .on_key_up_capture(Editor::key_up)
        .run();
}
