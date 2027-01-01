---
title: Inspecting Files
description: Browse node trees, search by name or type, and dig into properties from the terminal.
---

# Inspecting Files

The CLI lets you explore design documents without opening the editor. Every command also works on the live app — just omit the file argument.

::: tip Install

The CLI is not on npm yet. Run it with [Bun](https://bun.sh) from a checkout:

```sh
git clone https://github.com/dalfiannur/open-canvas.git
cd open-canvas && bun install
bun opencanvas --help
```

The guides write every command as `opencanvas`; put `bun opencanvas` in its place.

:::

## Document Info

Get a quick overview — page count, total nodes, fonts used, file size:

```sh
opencanvas info design.fig
```

## Font Diagnostics

Report requested font faces, available sources, substitutions, and affected layers:

```sh
opencanvas fonts design.fig
opencanvas fonts design.fig --json
opencanvas fonts --document-id tab-123 --page-id 0:1
```

File mode checks all document pages using the CLI host's available fonts without downloading online fonts. Live mode reports the targeted app document/page, whose loaded fonts may differ from the CLI host. Faces are reported as `available`, `substituted`, `saved-glyphs` (missing, but every text using it still draws from the glyphs saved in the file until it is edited), or `unresolved`; JSON output includes `faithful`, `faces`, and `issues`.

Commands that read a document file draw with the fonts installed on the machine, as the desktop app does, before bundled and online fonts: the system and user font folders on macOS, Windows, and Linux (`~/.fonts` and the `fonts` folder of each XDG data directory). Set `OPENCANVAS_FONT_DIRS` to a list of folders, separated as in `PATH`, to read fonts from those instead, or to an empty value to read none, so a CI export does not depend on the machine's fonts. Faces are matched by name, then by the weight and slant the font itself declares.

Use [export font policies](./exporting#font-substitution-policy) to warn about or reject substitutions during file-backed raster and PDF exports.

## Node Tree

Print the node hierarchy of a page:

```sh
opencanvas tree design.fig
opencanvas tree design.fig --depth 2   # top-level layers and their children
```

```
[0] [page] "Getting started" (0:46566)
  [0] [section] "" (0:46567)
    [0] [frame] "Body" (0:46568)
      [0] [frame] "Introduction" (0:46569)
        [0] [frame] "Introduction Card" (0:46570)
          [0] [frame] "Guidance" (0:46571)
```

## Find Nodes

Search by type:

```sh
opencanvas find design.fig --type TEXT
```

Search by name:

```sh
opencanvas find design.fig --name "Button"
```

Both flags can be combined to narrow results further.

## Query with XPath

Use XPath selectors to find nodes by type, attributes, and tree structure:

```sh
opencanvas query design.fig "//FRAME"
```

### Useful patterns

**By type:**

```sh
opencanvas query design.fig "//TEXT"                    # All text nodes
opencanvas query design.fig "//COMPONENT"               # All components
opencanvas query design.fig "//INSTANCE"                # All instances
```

**By attributes:**

```sh
opencanvas query design.fig "//FRAME[@width < 300]"                # Frames under 300px wide
opencanvas query design.fig "//*[@cornerRadius > 0]"               # Rounded corners
opencanvas query design.fig "//*[@visible = false]"                # Hidden nodes
opencanvas query design.fig "//TEXT[@fontSize >= 24]"              # Large text
opencanvas query design.fig "//*[@opacity < 1]"                    # Semi-transparent nodes
```

**By name and text content:**

```sh
opencanvas query design.fig "//TEXT[contains(@name, 'Button')]"    # Name contains 'Button'
opencanvas query design.fig "//TEXT[contains(@text, 'Hello')]"     # Text content contains 'Hello'
```

**By hierarchy:**

```sh
opencanvas query design.fig "//SECTION//TEXT"            # Text inside sections
opencanvas query design.fig "//FRAME/TEXT"               # Direct text children of frames
opencanvas query design.fig "//COMPONENT_SET//INSTANCE"  # Instances inside component sets
```

### Queryable attributes

`name`, `width`, `height`, `x`, `y`, `visible`, `opacity`, `cornerRadius`, `fontSize`, `fontFamily`, `fontWeight`, `layoutMode`, `itemSpacing`, `paddingTop`, `paddingRight`, `paddingBottom`, `paddingLeft`, `strokeWeight`, `rotation`, `locked`, `blendMode`, `text`, `lineHeight`, `letterSpacing`

### Example output

```
  Found 5 nodes

[0] [frame] "Logo  92×32" (0:9)
[1] [frame] "logo-short-6  31×32" (0:10)
[2] [frame] "wrapper  128×73" (0:20)
[3] [frame] "pen-drawing  148×52" (0:21)
[4] [frame] "surprised-emoji  32×32" (0:26)
```

## Node Details

Inspect all properties of a specific node by its ID:

```sh
opencanvas node design.fig --id 1:23
```

## Pages

List all pages in the document:

```sh
opencanvas pages design.fig
```

Commands that work on one page — `tree`, `find`, `query`, the `analyze` commands, `export`, `eval`, `tool call`, and the `diff` commands that compare layers — take it as `--page` with its name or `--page-id` with its ID from `opencanvas pages`, but not both. Without either, they work on the page a file opens on, its first, or the app's current page; `export` takes the first page in both, so the same command exports the same page from a file and from the running app. `tree`, `find`, `query`, `node`, `pages`, and `analyze` run the same tools as MCP, and their `--json` output is the tool's result:

```sh
opencanvas tree design.fig --page "Components"
opencanvas find design.fig --page-id 0:46566 --type TEXT
```

## Variables

List design variables and their collections:

```sh
opencanvas variables design.fig
```

## Live App Mode

When the desktop app is running, omit the file argument — the CLI connects via RPC and operates on the live canvas:

```sh
opencanvas documents list    # list open document/page IDs
opencanvas tree              # inspect the active live document
opencanvas tree --document-id tab-123 --page-id 0:1
opencanvas eval --document-id tab-123 --page-id 0:1 -c "..."
```

Use `opencanvas documents list --json` in agent workflows, then pass `--document-id` and `--page-id` explicitly instead of relying on the visible active tab/page. To open, save, switch, and close documents, undo, change settings, or call any editor tool, see [Controlling the App](/developers/cli/app-control).

## Lint Designs

Check documents for naming, layout, structure, and accessibility issues:

```sh
opencanvas lint design.fig
opencanvas lint design.pen --preset strict
opencanvas lint design.fig --rule color-contrast
opencanvas lint design.fig --list-rules
opencanvas lint design.fig --fix -o fixed.fig
```

Use `--json` for machine-readable output; each message carries its `fix` and `suggestions` as data. `--fix` applies the safe fixes — binding colors to the color variable they match and rounding geometry to whole pixels — and writes the result to the `.fig` file given with `-o`.

## JSON Output

All commands support `--json` for machine-readable output — pipe into `jq`, feed to CI scripts, or process with other tools:

```sh
opencanvas tree design.fig --json | jq '.children[] | .name'
```
