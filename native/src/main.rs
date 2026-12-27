//! OpenPencil's native editor window: the `.fig` reader in Rust, drawn with egui.

mod app;
mod bitmap;
mod canvas;
mod document;
mod network;
mod paint;

use std::path::PathBuf;

fn main() -> eframe::Result {
    let path = std::env::args_os().nth(1).map(PathBuf::from);
    let options = eframe::NativeOptions {
        viewport: eframe::egui::ViewportBuilder::default()
            .with_title("OpenPencil")
            .with_app_id("io.github.dalfiannur.open-canvas-native")
            .with_inner_size([1280.0, 800.0]),
        multisampling: 4,
        ..Default::default()
    };
    eframe::run_native(
        "OpenPencil",
        options,
        Box::new(move |_| Ok(Box::new(app::App::new(path.as_deref())))),
    )
}
