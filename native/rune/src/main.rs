//! OpenPencil's editor window drawn with Rune.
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

/// The window over the file at `path`, or over nothing.
fn app(path: Option<PathBuf>) -> App<Editor> {
    let spec = AppSpec {
        fonts: &[scene::INTER],
        on_key: Some(Editor::key_down),
        ..AppSpec::new(
            "OpenPencil",
            WINDOW,
            || Editor::new(None, WINDOW),
            editor::view,
        )
    };
    App::new_with(spec, move || Editor::new(path.as_deref(), WINDOW))
        .on_key_up_capture(Editor::key_up)
        .on_close_request(Editor::close_requested)
        .on_quit_request(Editor::quit_requested)
}

fn main() {
    app(rune::extra_args().first().map(PathBuf::from))
        .app_id("io.github.dalfiannur.open-canvas-native")
        .run();
}
