# @opencanvas/comark

Renders an [Open Canvas](https://github.com/dalfiannur/open-canvas) spec outside the editor with [Comark](https://comark.dev): its Markdown, the values its `:token`s show, its `::tokens` tables, and its `::instance` blocks as the editor drew them. It needs no engine, so it runs anywhere Comark does, in a browser too.

A spec's Markdown names variables and components that only its document knows, so the editor exports a **spec bundle** with them: in the Design panel's **Export** section, choose **Spec bundle** to save a `.spec.json` file, or run `opencanvas export design.fig --format spec --node <id>`.

```ts
import { readSpecBundle, specBundle } from '@opencanvas/comark'
import { parseMarkdown } from 'comark'

const read = readSpecBundle(text)
if (!read.ok) throw new Error(read.error)
const tree = await parseMarkdown(read.bundle.markdown, { plugins: specBundle(read.bundle) })
```

`specBundle(bundle)` is the spec's syntax plus a plugin that turns its tokens, tables, and instances into plain elements once the Markdown is parsed, so any Comark renderer shows the result: Vue, React, Svelte, Angular, or HTML. With Vue, `defineSpecComponent(bundle)` from `@opencanvas/comark/vue` is a `<Markdown>` component with those plugins; Nuxt renders it through `@comark/vue`'s module.

To show parts of a `.fig` file straight from Markdown when your site builds, without exporting a bundle, use `openCanvas({ documents })` from `@opencanvas/cli/comark`, which opens the document with Open Canvas's engine in Node. See [Designs in Markdown](https://github.com/dalfiannur/open-canvas/blob/master/packages/docs/developers/comark/).

The rendered parts carry classes for a page's styles: `op-spec-token` and `op-spec-swatch` for a token, `op-spec-tokens` for a table, `op-spec-instance` for an instance image, and `op-spec-missing` for what the bundle has nothing for.
