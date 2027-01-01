# @opencanvas/core

Editor engine for [Open Canvas](https://github.com/dalfiannur/open-canvas): the CanvasKit (Skia WASM) renderer, Taffy layout, the framework-agnostic editor with undo and selection, the Figma Plugin API compatibility layer, the AI/MCP tool definitions, clipboard and vector conversion, and format-neutral document I/O.

It depends on `@opencanvas/scene-graph`, `@opencanvas/pen`, `@opencanvas/kiwi`, and `@opencanvas/fig`, and keeps browser DOM out so it runs in the app, the CLI, the MCP server, and headless scripts alike.

The root entry is the editor: `createEditor` and its types. Everything else comes from the subpaths listed in `package.json` `exports`, for example `@opencanvas/core/io`, `@opencanvas/core/geometry`, and `@opencanvas/core/canvaskit`, and each name has exactly one of them.

Scripts get two globals through `compileScript` from `@opencanvas/core/tools`: `figma`, the Figma Plugin API over a document, and `opencanvas` (`OpenCanvasAPI` from `@opencanvas/core/opencanvas-api`), what Open Canvas adds to it in the same style, such as making a component behave as a Reka UI control:

```ts
import { FigmaAPI } from '@opencanvas/core/figma-api'
import { compileScript } from '@opencanvas/core/tools'

await compileScript(`
  const set = figma.currentPage.findOne((n) => n.name === 'Switch')
  opencanvas.setBehaviour(set, { kind: 'switch', values: { value: 'State' } })
`)(new FigmaAPI(graph))
```

- Programmable overview and SDK docs: https://github.com/dalfiannur/open-canvas/blob/master/packages/docs/developers/
- Source and issues: https://github.com/dalfiannur/open-canvas

MIT License.
