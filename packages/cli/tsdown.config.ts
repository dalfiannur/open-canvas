import { defineConfig } from 'tsdown'

import { libraryConfig } from '@opencanvas/package-artifacts-tools/tsdown'

export default defineConfig(
  libraryConfig({
    entry: {
      index: './src/index.ts',
      'commands/index': './src/commands/index.ts',
      'comark/index': './src/comark/index.ts'
    },
    // A Node program: chunks keep rolldown's hashed names, and nothing is shaken out.
    platform: 'node',
    treeshake: false,
    hash: true,
    chunks: 'default',
    // The MCP server ships inside the CLI; Core and CanvasKit are the CLI's dependencies.
    alwaysBundle: ['@opencanvas/mcp', /^@opencanvas\/mcp\//],
    neverBundle: ['@opencanvas/core', /^@opencanvas\/core\//, '@opencanvas/canvaskit']
  })
)
