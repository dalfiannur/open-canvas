# open-pencil-native-rune

The editor window's canvas drawn with [Rune](https://github.com/dalfiannur/rune) (the
`dalfiannur/rune` fork, pinned by revision in `Cargo.toml`), to take over from the egui window in
`../src` once its panels move across. It reads files with the document model in `../model`, and is
not a member of the repository's workspace: Rune needs a newer toolchain (`rust-toolchain.toml`)
and brings its own lockfile.

```sh
cd native/rune
cargo run --release -- design.fig
```

Without an argument, open a file with `Ctrl+O` or drop one on the window.

## What it does

- Draws what the egui window draws, and also layer and background blurs, inner shadows, shadows of
  any shape, and text in Inter.
- Pans with the wheel, middle drag, space and drag, or a drag on empty canvas; zooms with `Ctrl`
  and the wheel, a pinch, or `Ctrl` with `+` and `-`.
- `Ctrl+0` zooms to 100% and `Shift+1` fits the page.
- Selects by click and moves a layer by dragging it; `Escape` clears the selection.
- `PageUp` and `PageDown` change pages.

## Not yet

- No layers or properties panels, and edits stay in memory.
- Every layer of the page is painted on each frame, including those outside the window: a page
  of about 100,000 shapes takes about 36 ms a frame in a debug build.
- Pattern fills, blend modes, and masks are not drawn. What else departs from the file, such as a
  background blur on a shape that is not a box, is counted on standard error when a page is shown.

## Checking it without a window

A debug build renders headless, so keep it away from any display:

```sh
env -u DISPLAY -u WAYLAND_DISPLAY cargo run -- design.fig --snap canvas.png --scale 1
```

`--script events.json` sends pointer, wheel, and key events before the picture is taken, such as
`[{"t": 0.1, "type": "key", "name": "0", "cmd": true}]` for a view at 100%, which can be set beside
`bun open-pencil export` of the page's layer.

```sh
cargo clippy --all-targets
cargo fmt --check
```
