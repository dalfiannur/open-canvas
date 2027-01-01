# open-pencil-native-rune

The editor window drawn with [Rune](https://github.com/dalfiannur/rune) (the `dalfiannur/rune`
fork and its component kit, pinned by revision in `Cargo.toml`). It reads files with the document
model in `../model`, and is not a member of the repository's workspace: Rune needs a newer
toolchain (`rust-toolchain.toml`) and brings its own lockfile.

```sh
cd native/rune
cargo run --release -- design.fig
```

Without an argument, open a file with `Ctrl+O` or drop one on the window. On Linux the Open and
Save as dialogs are the desktop's own, through `xdg-desktop-portal`. Building needs the
system's OpenSSL headers on Linux (`libssl-dev`), which the font downloads use.

> [!WARNING]
> Saved files are checked with this repository's Rust and TypeScript readers, not yet in Figma.
> Keep the `.bak` beside a file until you have opened the saved one there.

## The window

It is laid out as Figma's: the navigation bar with the main menu behind the logo, the file's name,
`Pages`, and `Layers` on the left, the toolbar floating over the canvas, and `Design` and
`Prototype` on the right. It follows the system's light or dark theme, which the main menu's
`Preferences` overrides until the window closes. Frames carry their names on the canvas, and the
selected layer its size.

> [!NOTE]
> Parts of the interface are there ahead of what they do, and say so when used: `Agents`,
> `Tools`, `Variables`, `Prototype`, sharing and presenting, the scale, pen, pencil, arrow,
> section, and slice tools, comments, actions, Dev Mode, searching assets, the pixel grid,
> rulers, and JPG, SVG, and PDF export.

## What it does

- Lists the pages and reads one when it is first shown, so a large file opens at the speed of its
  first page. The canvas a file keeps what it takes from libraries on is not listed.
- Draws frames, rectangles with per-corner radii, ellipses, vector outlines, text, solid and
  gradient fills (linear, radial, angular, diamond), and strokes (centered, inside, outside on
  rectangles and ellipses; a vector's own stroke outline). A vector with no saved outline is read
  from its vector network.
- Sets each text in the font its layer names, with its weight and italic. Inter is bundled; other
  fonts are the installed ones, and those not installed are [fetched from Google Fonts](#fonts).
  Automatic line height is the one the file's own layout has.
- Draws the ranges of a text styled on their own: family, weight, italic, size, color, letter
  spacing, line height, underline, strikethrough, upper, lower, or title case, and small caps
  where the font has them. Typing into such a text keeps the styles with their words, on screen
  and in the saved file.
- Lays out bulleted, numbered, and check lists with their nesting and markers, paragraph spacing,
  and a first line's indent.
- Aligns a text to the top, middle, or bottom of its box, and trims its leading to the cap height.
- Cuts a truncated text short with an ellipsis, after its number of lines or those its box holds.
- Draws image fills (PNG, JPEG, GIF, WebP) in the Fill, Fit, Crop, and Tile modes, and a video's
  poster frame, without the paint's color adjustments.
- Draws drop shadows, inner shadows of boxes and circles, and layer and background blurs.
- Draws only the layers that show: those outside the view, those under half a screen point, and
  strokes thinner than a twentieth of one are left out of a frame.
- Masks the layers above an alpha, vector, or luminance mask, and composites every blend mode of paints and
  layers: Multiply, Screen, Lighten, and Linear dodge by the GPU's blend functions, the rest by a
  shader reading what lies under, with the W3C formulas.
- Pans with the wheel, middle drag, or space and drag; zooms with `Ctrl`
  and the wheel, a pinch, or `Ctrl` with `+` and `-`.
- `Ctrl+0` zooms to 100% and `Shift+1` fits the page.
- Makes layers with the toolbar's tools or their keys: `F` a frame, `R` a rectangle, `L` a line,
  `O` an ellipse, `T` a text, and a polygon and a star from the shape button's menu. A drag draws it, with
  `Shift` for even sides and `Alt` around the press, or a click makes one 100 units square. A line
  goes from where the press was to where it is let go, with `Shift` to an eighth of a turn. A
  polygon's sides, and a star's points and inner ratio, are set in the right sidebar. It goes
  on top of the deepest frame under the press, or of the page; in auto layout it takes the
  turn pointed at, in a grid an empty cell, and in a full grid it stays where drawn. A new text is
  typed where it stands, and a clicked one takes the size of its characters. `V` or `Escape` puts
  the tool away.
- Types a text on the canvas after a double click on it once selected, or `Enter`: a field set in
  the text's font stands in its place, with the layout following each key. `Enter` breaks a line;
  `Escape`, `Ctrl+Enter`, or a press elsewhere leaves it. A text left empty is deleted, and one
  undo takes back what was typed in one go.
- Selects several layers with `Shift` and click, with `Ctrl` or `Shift` in the tree, or with a box
  dragged from empty canvas or the bare part of a frame of the page, which takes what it crosses.
  `Ctrl+A` takes every layer beside the selected one. Several are moved, deleted, and duplicated
  at once, as one undo step; those auto layout places are moved one at a time.
- Selects by click a level at a time, as Figma does: what the page's frames, components, and
  sections hold, then with each double click one level further into it, and beside a selected layer
  at its own level. `Ctrl` and click takes the layer on top, however deep it is. `Escape` clears the
  selection.
- Outlines what a click at the pointer would select.
- Brings the selected layers to the front of their siblings with `]` and sends them to the back
  with `[`, or with `Ctrl` moves them one sibling that way. In auto layout that is also their turn.
- Aligns the selected layers to the box around them, or one alone to what holds it, and spaces
  three or more evenly, with the buttons under `Position`, the menu beside them, or Figma's keys: `Alt` with `A`,
  `H`, `D`, `W`, `V`, or `S`, and `Alt+Shift` with `H` or `V` to space. What auto layout places
  stays.
- Moves the selected layers with the arrow keys by 1, or by 10 with `Shift`, and gives one that
  auto layout places the next turn or grid cell that way. They work from the tree too. A held key is
  one undo step.
- Moves a layer by dragging it. A drag from inside the selected layer moves it, whatever of its own
  lies under the pointer, so one picked in the tree moves from anywhere in it.
- Snaps a dragged layer or handle to the sides and middles of the layers beside it and of the
  frame that holds them, showing the line it lined up on, and else moves by whole pixels. `Ctrl`
  held during the drag turns this off.
- Rotates the selected layer by the angle under `Position`, or by a drag from just outside one of
  its corners, with `Shift` to 15 degrees; a turn is about its middle. `Flip horizontal` (`Shift+H`),
  `Flip vertical` (`Shift+V`), and `Rotate 90°` take everything selected about the middle of the box
  around it. Layers inside instances keep their component's turn.
- Resizes the selected layer by the corners and sides of its box, with `Shift` keeping its
  proportions and `Alt` its middle. A frame's children follow their constraints and auto layout, a
  group's or a boolean operation's scale with it, and vectors are drawn at the new size. What the
  file only holds drawn (arcs, lines with their caps and dashes, and polygons and stars with
  rounded corners) and layers inside instances have no handles.
- Sets how a layer in a frame follows its sides as the frame is resized, behind the button beside
  its position: by a press on the diagram, with `Shift` for both sides of an axis, or from a menu
  for each axis. Dashed lines show what they hold the layer to. A group's layers take them, and
  what auto layout places does not.
- `Delete` or `Backspace` deletes the selected layer with all it holds, and a group it leaves
  empty. Layers inside instances stay, and so does a component while instances outside what is
  deleted place it; a message over the canvas says why.
- `Ctrl+D` duplicates the selected layer as it is now and selects the copy, which stands after it:
  in the same place in its parent, in a grid in the first empty cell, and on the page itself to
  its right. The copy of a component is an instance of it, and that of a variant another variant.
  Layers inside instances, and frames holding slot content, are not duplicated.
- `Ctrl+Alt+K` makes the selection a main component: a frame or a group as it is, anything else
  in one named after it. The `Assets` tab lists the file's components, and a press or a drag to
  the canvas places an instance. Instances show what is done to their component once the drag or
  the typing is over, keeping what they override. `Ctrl+Alt+Shift+K` goes from an instance to its
  component, and `Ctrl+Alt+B` detaches it into a frame that shows what it did.
- An instance's `Properties` choose its variant and set its boolean, text, and instance swap
  properties. A component or a set lists what it defines under `Properties`, where `+` adds a
  property and a click names it, sets its default or a variant property's values, or deletes it.
  The property button of `Appearance`, `Typography`, or a nested instance binds a layer of a
  component to a property. `Add variant` puts a copy of a component below it in its set, and
  `Combine as variants` makes a set of the selected components.
- Lays out auto layout again after an edit: hugging frames and groups, filling children, gaps,
  padding, alignment, spread spacing, wrapping, minimum and maximum sizes, and the constraints of
  what stands outside the flow. Texts are measured in the window's fonts.
- Lays out grids: fixed, hugging, and flexible columns and rows, their gaps, children that span
  several or fill their cell, and where each stands in it.
- Dragging a layer that auto layout places changes its turn among its siblings, and one in a grid
  its cell: an empty one, or that of a child spanning as much, which takes the cell left. Sizing a
  side by hand makes a side that hugged, filled, or followed its text fixed.
- `PageUp` and `PageDown` change pages, as does the list of pages. `+` over it adds a page, a
  double click or `Rename` on a right click renames one, and `Delete` there removes it with all it
  holds, unless it is the only one or holds a component placed on another. A drag of its row
  moves a page among the others, and `Duplicate` adds a copy after it, whose components are
  others, placed by the instances copied with them.
- With nothing selected, `Page` in the right sidebar sets the color of the canvas, which the file
  keeps.
- With nothing selected, `Styles` lists the file's own text, color, effect, and layout guide
  styles by folder. `+` adds one, a click edits it, and a right click deletes it:
  layers that follow it take what changes, and keep how they look once it is gone.
- A fill, stroke, text, effects, or layout guides that follow a style show its name with a button
  that detaches it. The styles button of `Fill`, `Stroke`, `Typography`, `Effects`, and
  `Layout guide` picks a style or makes one of the selected layer. A color, font, effect, or guide
  of the layer's own takes it off its style.
- `Layout guide` gives a frame, component, or instance squares, columns, or rows, each set,
  hidden, or removed in its popover: size, count or `Auto`, whether they stretch or start from a
  side or the middle, margin or offset, gutter, and color. They are drawn over the canvas, clipped
  by the frames that clip their frame, and never exported; `Shift+G` hides them all.
- Shows the page's layers as a tree with an icon for each one's kind, components in purple. The
  row under the pointer has an eye that hides its layer, a hidden one keeps it, and a double click
  on a row renames the layer. Selecting on the canvas opens the tree to the layer.
- Moves layers by dragging their rows: between rows to take a turn among their siblings, or onto a
  frame, group, component, or section to go on top of what it holds, staying where they are on the
  page unless auto layout or a grid places them. A selected row carries the selection, as one undo
  step, and a group left empty is deleted. A message over the canvas says why a move cannot be: layers do not
  leave or enter instances or component sets, a component goes into no other
  component nor a layer into a component it has an instance of, a section stays on the page or in a
  section, and a grid needs an empty cell.
- `Ctrl+C`, `Ctrl+X`, and `Ctrl+V` copy, cut, and paste layers within the opened file, also across
  its pages, with their edits as they were when copied. They go into the selected frame, component,
  or section, else over the topmost selected layer, else on top of the page; they keep their place
  on the page where that shows, and else come to the middle of the frame or the view. A component
  is pasted as an instance of it, and one that was cut as itself. A field being typed in keeps
  these keys for its text.
- `Shift+A` gives the selected frame or component the auto layout its layers already stand in (a row
  or column, with their gap, the room around them, and their alignment), and wraps any other
  selection in a new frame that has it. Direction, gap, padding, alignment, and wrapping are set
  under `Auto layout` in the right sidebar, where it is added and removed too.
- Sets each side of a frame with auto layout, a layer in its flow, or a text to `Fixed`, `Hug`, or
  `Fill` from the menu in its `W` or `H` field, takes a layer out of the flow as
  `Absolute position`, and holds one between a least and a most width and height. Filling a side
  the frame hugs keeps the frame's size there.
- `Ctrl+G` groups the selected layers where the topmost of them is, without moving any, and
  `Ctrl+Shift+G` puts what a selected group, frame, or section holds in its place. In auto layout
  the group takes the turn of what it holds.
- Edits position, size, opacity, visibility, radius, solid colors and their alpha, and stroke
  weight in the right sidebar. A number is typed, or dragged sideways; a color opens in a picker
  beside the sidebar.
- Sets a text's font, found by typing in the list of Inter, the machine's families, and those the
  file names, its weight and slant, line height, letter spacing, and alignment across and down.
  Ranges styled on their own keep their styles.
- Rounds a rectangle's corners together, or one by one behind the button beside the radius, which
  reads `Mixed` while they differ.
- Adds a solid fill or stroke with `+` in the right sidebar, over the ones the layer has, and
  removes one with `−`. A first stroke is 1 wide. Gradient and image paints are kept, and cannot be
  removed or changed. The eye beside a paint hides it, which keeps it in the file. A stroke is
  put inside, on, or outside its outline, except on a vector whose stroke the file holds drawn.
- `Clip content` sets whether a frame clips what it holds.
- `Ctrl+Alt+G` puts the selection in a new frame that paints nothing.
- Combines the selected layers as Union, Subtract, Intersect, or Exclude, from the header of the
  panel, the `Vector` menu, or `Alt+Shift+U`, `S`, `I`, and `E`. The outline is computed from the
  layers with their curves kept, and follows them as they are edited. The header changes the
  operation of one, and `Ctrl+Shift+G` takes it apart. A text cannot be combined yet.
- `Ctrl+E`, or `Flatten` in the `Vector` menu, makes the selected shapes, vectors, boolean
  operations, groups, and texts one vector, painted as the topmost of them is; one layer keeps its
  name and turn. A text is flattened from the glyphs Figma saved for it, so one typed or edited
  here cannot be. Frames, sections, components, and instances are not flattened.
- `Ctrl+Alt+M`, or the button in the header of the panel, makes the selected layer a mask of the
  ones above it, or several layers a `Mask group` whose bottom one masks the rest, and takes
  masks off again. `Mask` chooses what lets them through: how opaque it paints (`Alpha`), its
  shape (`Vector`), or how light and opaque it paints (`Luminance`, which takes an image by its
  opacity alone). The tree marks the layers a mask holds, and a click goes through what it cuts
  away. Layers inside instances mask as their component's do.
- `H` takes the hand, with which a drag moves the view; `V` or `Escape` puts it away.
- Adds a drop shadow with `+` beside `Effects`, over the ones the layer has, and removes an effect
  with `−`. A press on its name opens its kind (drop shadow, inner shadow, layer blur, or
  background blur), offset, blur, spread, and color. The eye beside it hides it. Noise and glass
  are kept as the file has them.
- `Ctrl+Z` undoes an edit and `Ctrl+Shift+Z` or `Ctrl+Y` redoes it, showing the layer it changed,
  on its page. A drag, a scrub, or a typed value is one step.
- Exports the selected layers, or with none the page, as PNG files from `Export` in the right
  sidebar, `Ctrl+Shift+E`, or the main menu, at 0.5x to 4x, several scales at once. A picture is
  drawn as the window draws it, with a clear ground, as large as what the layer paints, its
  outside strokes and shadows included. One file is saved where a dialog says; several go into a
  folder, numbered rather than written over what is there.
- `Ctrl+S` or Save writes the edits into the opened file, and `Ctrl+Shift+S` into another. The
  file as it was before the first save stays in `<name>.bak`.
- Closing the window, quitting, or opening another file over unsaved edits asks first.

Keys go to whatever has focus, so after using the tree or a field, press on the canvas to hand
them back to it.

## Fonts

A family that is not installed is asked of Google Fonts, one file for each weight and slant the
page uses, which sends Google the family's name. The page is shown in Inter and set again when the
files arrive. They are kept in the user's cache folder
(`~/.cache/io.github.dalfiannur.open-canvas-native/fonts` on Linux), so each is downloaded once.
`OPENPENCIL_ONLINE_FONTS=off` stops the downloads and leaves the cache in use. A font that cannot
be had is named on standard error.

## Saving

Only the records an edit changes are written again, and of those only the changed fields; the
rest of the file stays as its bytes. An edit of a layer inside an instance is saved as the
instance's override, and one of a visibility or a text that a component property binds as that
property's value, so it also changes the other layers bound to it. As in Figma, a layer inside
an instance cannot be moved, resized, or reordered by hand; where layout moves or resizes one,
the instance saves that as its own layout.

A copy's records are those of the layer it copies under new GUIDs, and a new layer's record holds
what Figma gives a new one.

A deleted layer's records leave the file. Their bytes are kept while the window is open, so undo
puts them back after a save too.

Before anything is written, the new file is read back. If an edit would not return as it is shown,
nothing is saved and a message over the canvas names the layer and the property.

## Not yet

- A resize follows constraints also with `Ctrl` held, where Figma then ignores them.
- A text on a turned layer is typed upright, and shows turned again once it is left.
- Export rows are not read from the file or saved into it, and last until another file is opened.
  Exporting needs a graphics device Vulkan or the platform's own API offers, a software one
  included. A page is exported without its background color.
- A layer's own alignment across auto layout is kept and followed, but cannot be set. Least and most
  sizes and `Fill` are not set inside instances or grids.
- A grid's columns, rows, and gaps cannot be edited, and a child that names no cell stays where the
  file has it. Fixed and hugging tracks follow CSS, as no fixture has them to compare with.
- Layers are not pasted from or into other files or other apps, Figma included, and opening another
  file empties what was copied.
- A closed row of the tree does not open while a drag is held over it, and a layer moved out of
  auto layout keeps its fill sizing, which shows again only in another.
- While a text is typed it shows in its layer's one style: list markers, paragraph spacing and
  indent, ranges styled on their own, and upper, lower, or title case show again once it is left.
- A new text is set in Inter Regular 12, and there is no tool for arrows, vectors, or sections.
  A layer's name does not follow the text typed into it until Figma renames it.
- A new polygon, star, or line is stroked centered on its shape, where Figma strokes a new polygon
  inside it.
- A vector resized by hand is stroked centered on its shape, without its dashes and caps, until
  Figma or Open Canvas draws its outlines again. A turned layer inside a group keeps its size as
  the group is resized.
- Snapping knows no ruler or layout guides, equal spacing, or layers outside the dragged one's
  parent. A turned layer's sides and a resize with `Shift` snap to nothing.
- Duplicating reads the page again, which takes about 0.15 s on a page of the Material 3 fixture
  and 1.6 s on one of the Nuxt UI fixture in a release build.
- Auto layout's baseline alignment stands as top alignment. Only what an edit changes is laid out: a
  frame the file has at a size its content does not give keeps it until something in it is edited.
- A changed text is saved without its laid-out glyphs, so until Figma or Open Canvas lays it out,
  this window spaces its lines as Inter does.
- Showing an edit of a component in its instances writes the file in memory and reads its pages
  again, which in a release build takes under 0.1 s on a small file and about 2.5 s on the
  Material 3 fixture, during which the window waits.
- A view that shows all of a very large page still paints all of it: in a release build the first
  page of the Material 3 fixture takes about a third of a second a frame and that of the Nuxt UI
  fixture about half a second, against a few milliseconds and about ten once zoomed to 100%.
- Pattern fills are not drawn.
- A font that is neither installed nor on Google Fonts, such as SF Pro, is set in Inter. No font
  is read from the file or from a folder beside it.
- Fonts downloaded from Google Fonts come without their small capitals, so small caps show only
  with an installed font that has them.
- What else departs from the file, such as a background blur on a shape that is not a box, is
  counted on standard error when a page is shown.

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
