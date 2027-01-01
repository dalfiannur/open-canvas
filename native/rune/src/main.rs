//! Open Canvas's editor window drawn with Rune.
//!
//! ```sh
//! opencanvas-native-rune [design.fig]
//! ```
//!
//! Fonts a document names that are not installed come from Google Fonts, unless
//! `OPENCANVAS_ONLINE_FONTS` is `off`.

mod editor;
mod raster;
mod scene;
mod webfonts;

use std::path::PathBuf;

use editor::Editor;
use rune::{App, AppSpec, Waker, dirs::AppDirs};

const WINDOW: (f32, f32) = (1280.0, 800.0);
const APP_ID: &str = "io.github.dalfiannur.open-canvas-native";

/// Lets the editor fetch missing fonts, from the cache alone where downloads are turned off.
fn fetch_fonts(editor: &mut Editor, waker: Waker) {
    let download = !std::env::var("OPENCANVAS_ONLINE_FONTS")
        .is_ok_and(|value| matches!(value.as_str(), "off" | "0" | "false"));
    let cache = AppDirs::new(APP_ID).map(|folders| folders.cache().join("fonts"));
    editor.connect(cache, download, waker);
}

/// The window over the file at `path`, or over nothing.
fn app(path: Option<PathBuf>) -> App<Editor> {
    let spec = AppSpec {
        fonts: &[scene::INTER],
        on_key: Some(Editor::key_down),
        // Tests stay off the network and the user's cache.
        setup: (!cfg!(test)).then_some(fetch_fonts as fn(&mut Editor, Waker)),
        poll: Some(Editor::poll),
        ..AppSpec::new(
            "Open Canvas",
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
        .app_id(APP_ID)
        .run();
}
