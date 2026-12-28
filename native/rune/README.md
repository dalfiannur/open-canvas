# open-pencil-native-rune

The editor window drawn with [Rune](https://github.com/dalfiannur/rune) (the `dalfiannur/rune`
fork and its component kit, pinned by revision in `Cargo.toml`). It reads files with the document
model in `../model`, and is not a member of the repository's workspace: Rune needs a newer
toolchain (`rust-toolchain.toml`) and brings its own lockfile.

```sh
cd native/rune
cargo run --release -- design.fig
```

Without an argument, open a file with `Ctrl+O` or drop one on the window.

## What it does

- Lists the pages and reads one when it is first shown, so a large file opens at the speed of its
  first page.
- Draws frames, rectangles with per-corner radii, ellipses, vector outlines, text in Inter, solid
  and gradient fills (linear, radial, angular, diamond), and strokes (centered, inside, outside on
  rectangles and ellipses; a vector's own stroke outline). A vector with no saved outline is read
  from its vector network.
- Draws image fills (PNG, JPEG, GIF, WebP) in the Fill, Fit, Crop, and Tile modes, and a video's
  poster frame, without the paint's color adjustments.
- Draws drop shadows, inner shadows of boxes and circles, and layer and background blurs.
- Pans with the wheel, middle drag, space and drag, or a drag on empty canvas; zooms with `Ctrl`
  and the wheel, a pinch, or `Ctrl` with `+` and `-`.
- `Ctrl+0` zooms to 100% and `Shift+1` fits the page.
- Selects by click and moves a layer by dragging it; `Escape` clears the selection.
- `PageUp` and `PageDown` change pages, as does the list of pages.
- Shows the page's layers as a tree with a checkbox for each one's visibility. Selecting on the
  canvas opens the tree to the layer.
- Edits name, position, size, opacity, visibility, radius, solid colors and their alpha, stroke
  weight, and text in the properties panel. A number is typed, or dragged sideways.
- `Ctrl+Z` undoes an edit and `Ctrl+Shift+Z` or `Ctrl+Y` redoes it, showing the layer it changed,
  on its page. A drag, a scrub, or a typed value is one step.

Keys go to whatever has focus, so after using the tree or a field, press on the canvas to hand
them back to it.

## Not yet

- Edits stay in memory: there is no writer for `.fig` yet, and auto layout is not recomputed.
- Every layer of the page is painted on each frame, including those outside the window: a page
  of about 100,000 shapes takes about 36 ms a frame in a debug build.
- Pattern fills, blend modes, and masks are not drawn, and every text is set in Inter rather than
  the font its layer names. What else departs from the file, such as a background blur on a shape
  that is not a box, is counted on standard error when a page is shown.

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
cargo test
cargo fmt --check
```

The tests in `src/editor/tests.rs` open `tests/fixtures/gold-preview.fig` (a Git LFS file) and send
pointer, wheel, key, and drop events to the window's runtime, so they need no display.

The crates' licenses, advisories, and sources are checked against `deny.toml`, by
`bun run check:crates:native` at the repository's root. CI's Native window job runs all of these.
