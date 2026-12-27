# open-pencil-rune-spike

A spike: draws the first layer of a `.fig` page with [Rune](https://github.com/dalfiannur/rune)
(the `dalfiannur/rune` fork, pinned by revision in `Cargo.toml`) so the picture can be set beside
CanvasKit's export of the same layer. It reads the file with the `.fig` reader and the document
model of the egui window (`../src/document.rs`), and is not a member of the repository's
workspace: Rune needs a newer toolchain (`rust-toolchain.toml`) and brings its own lockfile.

It opens no window. Run it headless, away from any display:

```sh
env -u DISPLAY -u WAYLAND_DISPLAY SPIKE_FIG=../../tests/fixtures/gold-preview.fig \
  cargo run -- --snap rune.png --scale 1
bun ../../packages/cli/bin/openpencil.js export ../../tests/fixtures/gold-preview.fig -o canvaskit.png
```

Both pictures are the size of the page's first layer. `SPIKE_PAGE` picks another page. The
causes the picture departs from the layer, such as paints the model does not read, are counted
on standard error.
