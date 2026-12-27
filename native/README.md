# open-pencil-native

A native editor window for OpenPencil written in Rust: no webview, no JavaScript. It reads
`.fig` files with the `open-pencil-fig` crate, keeps them as an owned layer tree, and draws them
with [egui](https://github.com/emilk/egui) (through `eframe`) and
[lyon](https://github.com/nical/lyon), which tessellates every layer's body into an egui mesh.

The document model, hit testing, and view math are the crate in `model/`, which the canvas
drawn with Rune in [`rune/`](rune/README.md) shares. That one is to take this window's place once
the panels move across.

```sh
cargo run -p open-pencil-native --release -- design.fig
```

Without an argument, open a file with `Ctrl+O` or drop one on the window.

## What it does

- Lists the pages and reads one when it is first shown, so a large file opens at the speed of
  its first page.
- Draws frames, rectangles with per-corner radii, ellipses, vector outlines, text, solid and
  gradient fills (linear, radial, angular, diamond), and strokes (centered, inside, outside on
  rectangles and ellipses; a vector's own stroke outline). A vector with no saved outline is read
  from its vector network.
- Draws image fills (PNG, JPEG, GIF, WebP) in the Fill, Fit, Crop, and Tile modes, and a video's
  poster frame, without the paint's color adjustments.
- Draws the drop shadows of filled, unrotated rectangles and circles, with a simpler soft edge
  than Figma's Gaussian.
- Pans with the wheel, middle drag, or space and drag; zooms with `Ctrl` and the wheel or a
  pinch; `Shift+1` fits the page.
- Selects by click, shows the layer tree with visibility toggles, and edits name, position, size,
  opacity, radius, solid colors, and text in the properties panel. Dragging a layer moves it.

## Not yet

Edits stay in memory: there is no writer for `.fig` yet. The canvas does not draw pattern fills,
inner shadows, layer and background blurs, shadows of other shapes, blend modes, masks, an inside
stroke on a closed vector (drawn centered), or the font a text layer names (egui's own fonts draw
it).
Auto layout is not recomputed after an edit.
