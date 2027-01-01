---
title: Convert Figma .fig to PDF, SVG, or PNG
description: Open a Figma .fig file without Figma and export it to PDF, SVG, PNG, JPG, or WEBP with the free, open-source Open Canvas CLI. No account, no upload.
---

# Convert Figma .fig to PDF, SVG, or PNG

A `.fig` file is what Figma saves when you choose **Save local copy**. You can turn one into a PDF or a picture without Figma, without an account, and without uploading the file anywhere.

Install the CLI first with `npm install -g @opencanvas/cli`, or put `npx @opencanvas/cli` in place of `opencanvas` in every command below. See [Install](./#install).

## Convert to PDF

```sh
opencanvas export design.fig -f pdf
```

This writes `design.pdf` in the current folder; name another path with `-o`. Text stays selectable and shapes stay vector.

A PDF holds one page of the design, the first unless you name another. List the pages, then export the one you want:

```sh
opencanvas pages design.fig
opencanvas export design.fig -f pdf --page "Mobile" -o mobile.pdf
```

## Convert to SVG, PNG, or JPG

```sh
opencanvas export design.fig -f svg              # vector, one page
opencanvas export design.fig -f png -s 2         # PNG at 2×
opencanvas export design.fig -f jpg -q 85        # JPG at quality 85
opencanvas export design.fig -f webp
```

An image can hold at most 67 million pixels. For a very tall page, lower the scale or export one frame with `--node`; `opencanvas tree design.fig` shows each layer's ID.

## Other formats

- [PowerPoint](./fig-to-pptx), with text and shapes you can still edit.
- [HTML, React, or Vue](./fig-to-html), with design tokens and animations.
- [Lottie](./fig-to-lottie), for an animated frame.

## What comes out the same

- Auto layout, components, instances, and variables are resolved as Figma resolves them before anything is drawn.
- Text is set in the file's own fonts when they are installed. When one is missing, the CLI draws a substitute and names it; pass `--font-policy strict` to stop instead. See [Missing fonts](./#missing-fonts).
- FigJam boards (`.jam`) and Figma Slides decks (`.deck`) open the same way.

## Questions

**Do I need Figma or a Figma account?** No. Open Canvas reads the file itself, on your computer.

**Can I export every page into one PDF?** Not yet: export each page with `--page`, or export the whole file to [PowerPoint](./fig-to-pptx).

**Can I edit the file instead?** Open it in the [Open Canvas editor](/download), which opens and saves `.fig` files.
