// Builds the module's WebAssembly into wasm/, unless it is current with its sources.
//   bun scripts/wasm.ts [--check]
import { join } from 'node:path'

import { buildWasmModule } from '@open-pencil/package-artifacts-tools/wasm'

import { EXPORTS } from '../src/exports'

await buildWasmModule(
  {
    packageDir: join(import.meta.dir, '..'),
    library: 'open_pencil_drawio',
    output: 'drawio.wasm',
    features: ['exports'],
    exports: [...EXPORTS, 'memory']
  },
  { check: process.argv.includes('--check') }
)
