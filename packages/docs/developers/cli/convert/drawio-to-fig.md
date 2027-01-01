---
title: Convert draw.io to Figma, PDF, or SVG
description: Convert a draw.io or diagrams.net diagram, including .drawio.png and .drawio.svg files, to a Figma .fig file, PDF, SVG, or PNG with the free, open-source Open Canvas CLI.
---

# Convert draw.io to Figma, PDF, or SVG

The Open Canvas CLI reads draw.io diagrams, also known as diagrams.net, and writes them as a `.fig` file of editable shapes and connectors, or as a PDF or a picture. It reads the `.drawio.png` and `.drawio.svg` pictures that carry their diagram inside, too.

Install the CLI first with `npm install -g @opencanvas/cli`, or put `npx @opencanvas/cli` in place of `opencanvas` in every command below. See [Install](./#install).

## Convert to .fig

```sh
opencanvas convert diagram.drawio
```

This writes `diagram.fig`, a board whose shapes, labels, and connectors are each their own layer. Open it in the [Open Canvas editor](/download).

## Convert to PDF, SVG, or PNG

```sh
opencanvas export diagram.drawio -f pdf
opencanvas export diagram.drawio -f svg
opencanvas export diagram.drawio.png -f png -s 2
```

A diagram with several pages exports its first page unless you name another with `--page`; `opencanvas pages diagram.drawio` lists them.

## Convert back to draw.io

draw.io is written as well as read, so a board made in Open Canvas, or a Mermaid flowchart, converts to it:

```sh
opencanvas convert board.fig -f drawio
opencanvas convert flow.mmd -f drawio
```

See [Mermaid to draw.io](./mermaid-to-drawio).

## Questions

**Do I need draw.io installed?** No. Open Canvas reads and lays out the diagram itself.

**Which extensions are read?** `.drawio`, `.dio`, `.drawio.png`, and `.drawio.svg`.
