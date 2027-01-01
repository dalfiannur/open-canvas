# @opencanvas/cli

Headless command line for [Open Canvas](https://github.com/dalfiannur/open-canvas) and `.fig` files: inspect documents and layers, query with XPath, export to PNG, JPG, WEBP, SVG, PDF, PPTX, JSX, HTML, or `.fig`, import HTML/CSS/Tailwind, lint design files, analyze and extract design tokens, and script documents through `eval` with a Figma Plugin API-compatible `figma` global and an `opencanvas` global for what Open Canvas adds, such as component behaviours and slots.

The package is not on npm yet. From a checkout of the repository, after `bun install`, `bun opencanvas` in place of `opencanvas` runs the command.

```sh
opencanvas --help
opencanvas eval design.fig -c "return figma.currentPage.children.length"
```

Inspection commands support `--json` for automation. The MCP server ships separately as `@opencanvas/mcp`.

- CLI reference: https://github.com/dalfiannur/open-canvas/blob/master/packages/docs/developers/cli/inspecting.md
- Scripting with the Plugin API: https://github.com/dalfiannur/open-canvas/blob/master/packages/docs/developers/cli/scripting.md
- Source and issues: https://github.com/dalfiannur/open-canvas

MIT License.
