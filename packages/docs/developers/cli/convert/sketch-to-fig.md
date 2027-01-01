---
title: Convert Sketch to Figma
description: Convert a .sketch file to a Figma .fig file, PDF, SVG, or PNG on your own computer with the free, open-source Open Canvas CLI. No Mac and no Sketch needed.
---

# Convert Sketch to Figma

The Open Canvas CLI turns a `.sketch` file into a `.fig` file that Figma and Open Canvas open. It runs on macOS, Windows, and Linux, so you need neither a Mac nor Sketch.

Install the CLI first with `npm install -g @opencanvas/cli`, or put `npx @opencanvas/cli` in place of `opencanvas` in every command below. See [Install](./#install).

## Convert to .fig

```sh
opencanvas convert design.sketch
```

This writes `design.fig` in the current folder. Name the output yourself with `-o`, which creates the folders it names:

```sh
opencanvas convert design.sketch -o handoff/design.fig
```

To bring the result into Figma, drag the `.fig` file onto Figma's file browser.

## Convert to PDF, SVG, or PNG

`export` reads the `.sketch` file directly, so you can skip the `.fig` step:

```sh
opencanvas export design.sketch -f pdf
opencanvas export design.sketch -f svg --page "Icons"
opencanvas export design.sketch -f png -s 2
```

## What carries over

- Pages, artboards, groups, shapes, text, images, and their fills, borders, and shadows.
- Symbols become components, and symbol instances become instances of them.
- Smart layout (stacks) becomes auto layout.

When something cannot be carried over, the command counts it by kind before writing:

```text
Sketch layers not read yet: 3 stack auto layout cannot match
✓ Converted design.sketch → design.fig
```

A stack or Smart Layout that auto layout cannot match keeps its layers where Sketch placed them, without the auto layout. A layer of a kind Open Canvas does not read yet is left out, so check the pages the message points to.

## Missing fonts

A Sketch file names its fonts but does not carry them. Install the fonts it uses for the closest match; otherwise the CLI sets the text in a substitute and tells you which ones. Pass `--font-policy strict` to stop instead. See [Missing fonts](./#missing-fonts).

## Questions

**Is my file uploaded anywhere?** No. The conversion runs on your computer. A font the design uses that is not installed may be downloaded, and a request to Google Fonts can name characters the text uses that its language files do not cover; see [Missing fonts](./#missing-fonts).

**Can I convert many files at once?** Run the command in a loop, for example `for f in *.sketch; do opencanvas convert "$f"; done`.

**Can I go back from .fig to .sketch?** No. Open Canvas reads Sketch files but does not write them.
