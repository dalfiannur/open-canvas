import { resolve } from 'node:path'

export function createOpenCanvasAliases(rootDir: string) {
  const emptyNodeModule = resolve(rootDir, 'vite/empty-node-module.ts')

  return [
    { find: /^fs$/, replacement: emptyNodeModule },
    { find: /^path$/, replacement: emptyNodeModule },
    { find: /^node:process$/, replacement: resolve(rootDir, 'vite/node-process.ts') },
    { find: '@', replacement: resolve(rootDir, 'src') },
    { find: '#storybook', replacement: resolve(rootDir, '.storybook') },
    { find: '#vue', replacement: resolve(rootDir, 'packages/vue/src') },
    { find: '#core', replacement: resolve(rootDir, 'packages/core/src') },
    { find: '#dom-css', replacement: resolve(rootDir, 'packages/dom-css/src') },
    { find: '#scene-graph', replacement: resolve(rootDir, 'packages/scene-graph/src') },
    {
      find: /^@opencanvas\/dom-css\/browser$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/browser.ts')
    },
    {
      find: /^@opencanvas\/dom-css\/export$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/export/index.ts')
    },
    {
      find: /^@opencanvas\/dom-css\/scene-graph$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/import/scene-graph.ts')
    },
    {
      find: /^@opencanvas\/dom-css\/jsx-runtime$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/import/jsx/runtime.ts')
    },
    {
      find: /^@opencanvas\/dom-css\/jsx-dev-runtime$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/import/jsx/dev-runtime.ts')
    },
    {
      find: /^@opencanvas\/dom-css$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/index.ts')
    },
    {
      find: /^@opencanvas\/scene-graph$/,
      replacement: resolve(rootDir, 'packages/scene-graph/src/index.ts')
    },
    { find: '@opencanvas/scene-graph', replacement: resolve(rootDir, 'packages/scene-graph/src') },
    { find: '#std', replacement: resolve(rootDir, 'packages/std/src') },
    { find: '@opencanvas/std', replacement: resolve(rootDir, 'packages/std/src') },
    { find: '#comark', replacement: resolve(rootDir, 'packages/comark/src') },
    {
      find: /^@opencanvas\/comark$/,
      replacement: resolve(rootDir, 'packages/comark/src/index.ts')
    },
    {
      find: /^@opencanvas\/comark\/vue$/,
      replacement: resolve(rootDir, 'packages/comark/src/vue.ts')
    },
    { find: '#emit', replacement: resolve(rootDir, 'packages/emit/src') },
    {
      find: /^@opencanvas\/emit$/,
      replacement: resolve(rootDir, 'packages/emit/src/index.ts')
    },
    { find: '#design-jsx', replacement: resolve(rootDir, 'packages/design-jsx/src') },
    {
      find: /^@opencanvas\/design-jsx$/,
      replacement: resolve(rootDir, 'packages/design-jsx/src/index.ts')
    },
    { find: /^@opencanvas\/pen$/, replacement: resolve(rootDir, 'packages/pen/src/index.ts') },
    { find: '@opencanvas/pen', replacement: resolve(rootDir, 'packages/pen/src') },
    { find: '@opencanvas/kiwi', replacement: resolve(rootDir, 'packages/kiwi/src') },
    { find: /^@opencanvas\/fig$/, replacement: resolve(rootDir, 'packages/fig/src/index.ts') },
    { find: '@opencanvas/fig', replacement: resolve(rootDir, 'packages/fig/src') },
    {
      find: /^@opencanvas\/mcp\/discovery$/,
      replacement: resolve(rootDir, 'packages/mcp/src/transport/discovery.ts')
    },
    {
      find: /^@opencanvas\/mcp\/transport$/,
      replacement: resolve(rootDir, 'packages/mcp/src/transport/paths.ts')
    },
    { find: '#theme', replacement: resolve(rootDir, 'packages/theme/src') },
    { find: /^@opencanvas\/theme$/, replacement: resolve(rootDir, 'packages/theme/src/index.ts') },
    { find: '@opencanvas/theme', replacement: resolve(rootDir, 'packages/theme/src') },
    { find: /^@opencanvas\/vue$/, replacement: resolve(rootDir, 'packages/vue/src/index.ts') },
    { find: '@opencanvas/vue', replacement: resolve(rootDir, 'packages/vue/src') },
    // Bundled fonts ship beside the sources, not inside them.
    {
      find: /^@opencanvas\/core\/assets\//,
      replacement: `${resolve(rootDir, 'packages/core/assets')}/`
    },
    { find: /^@opencanvas\/core$/, replacement: resolve(rootDir, 'packages/core/src/index.ts') },
    { find: '@opencanvas/core', replacement: resolve(rootDir, 'packages/core/src') }
  ]
}
