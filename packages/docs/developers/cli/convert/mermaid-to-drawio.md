---
title: Convert Mermaid to draw.io
description: Turn a Mermaid flowchart into an editable draw.io diagram, SVG, PNG, PDF, or board with the free, open-source Open Canvas CLI.
---

# Convert Mermaid to draw.io

A Mermaid flowchart is quick to write but hard to rearrange by hand. The Open Canvas CLI lays the chart out and writes it as a draw.io diagram whose boxes and arrows you can move, restyle, and keep editing in draw.io or diagrams.net.

Install the CLI first with `npm install -g @opencanvas/cli`, or put `npx @opencanvas/cli` in place of `opencanvas` in every command below. See [Install](./#install).

## Convert to draw.io

Save the flowchart as a `.mmd` or `.mermaid` file:

```mermaid
flowchart LR
  A[Sign up] --> B{Verified?}
  B -->|yes| C[Dashboard]
  B -->|no| D[Resend email]
```

Then convert it:

```sh
opencanvas convert signup.mmd -f drawio
```

This writes `signup.drawio`. Each node becomes a draw.io shape of the same kind, such as a rectangle or a decision diamond, and each link becomes a connector with its label.

## Convert to SVG, PNG, or PDF

```sh
opencanvas export signup.mmd -f svg
opencanvas export signup.mmd -f png -s 2
opencanvas export signup.mmd -f pdf
```

The SVG keeps its text as text, so it stays searchable and sharp at any size.

## Convert to a FigJam board

```sh
opencanvas convert signup.mmd
```

This writes `signup.fig`, a board that opens in the [Open Canvas editor](/download) with every node and connector as its own layer.

## Convert draw.io files

To turn a draw.io diagram into a PDF, a picture, or a `.fig` file, see [draw.io to Figma](./drawio-to-fig).

## What is supported

- Mermaid **flowcharts** (`flowchart` and `graph`), with their shapes, link styles, labels, and subgraphs. Other Mermaid diagrams, such as sequence or class diagrams, are not read yet.
- The chart is laid out when it is read, with its text measured in the fonts it is drawn in, so labels fit their boxes.

## Questions

**Does this need Mermaid or a browser?** No. Open Canvas parses and lays out the chart itself.

**Can I convert a draw.io diagram back to Mermaid?** No. Mermaid is read, not written.
