import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { runCommand } from '@opencanvas/package-artifacts-tools'

const TYPE_CONSUMER = `import { createEditor, type Editor } from '@opencanvas/core'
import { Frame, type TreeNode } from '@opencanvas/design-jsx'
import { htmlToDesignDocument, type DesignDocument } from '@opencanvas/dom-css'
import { loadDrawIO, type DrawIOFile } from '@opencanvas/drawio'
import { FIG_PACKAGE_STATUS, type FigContainerDocument } from '@opencanvas/fig'
import { loadHTMLEngine, type HTMLEngineCapture } from '@opencanvas/html-engine'
import { FIG_KIWI_DEFAULT_VERSION, buildFigKiwi } from '@opencanvas/kiwi/fig/container'
import type { GUID as KiwiGUID } from '@opencanvas/kiwi/fig'
import { parseFlowchart, type Flowchart } from '@opencanvas/mermaid'
import { parsePenFile, type PenDocument } from '@opencanvas/pen'
import { SceneGraph, type SceneNode } from '@opencanvas/scene-graph'
import { parseSketchFile, type SketchReadResult } from '@opencanvas/sketch'
import type { Color, Vector } from '@opencanvas/scene-graph/primitives'
import { testIdSelector } from '@opencanvas/vue/testing'

const graph = new SceneGraph()
const editorFactory: typeof createEditor = createEditor
declare const editor: Editor
declare const designDocument: DesignDocument
const color: Color = { r: 1, g: 0.5, b: 0, a: 1 }
const vector: Vector = { x: 1, y: 2 }
const tree: TreeNode = Frame({ w: 100 })
const maybeNode: SceneNode | undefined = graph.getPages()[0]
const penDocument: PenDocument = { version: '1', children: [] }
const figDocument: FigContainerDocument = { schemaDeflated: new Uint8Array([1]), dataRaw: new Uint8Array([2]) }
const kiwiGuid: KiwiGUID = { sessionID: 1, localID: 2 }
declare const drawioFile: DrawIOFile | null
const flowchart: Flowchart = parseFlowchart('flowchart LR\\n  A --> B')
declare const capture: HTMLEngineCapture
declare const sketchResult: SketchReadResult
void editorFactory; void editor; void designDocument; void color; void vector; void maybeNode
void penDocument; void figDocument; void kiwiGuid; void FIG_PACKAGE_STATUS
void FIG_KIWI_DEFAULT_VERSION; void buildFigKiwi; void parsePenFile; void htmlToDesignDocument
void parseSketchFile; void sketchResult.skipped
void testIdSelector; void tree; void drawioFile; void loadDrawIO; void flowchart; void loadHTMLEngine; void capture.nodes[0]?.box
`

export async function verifyTypeConsumer(root: string, consumerDirectory: string): Promise<void> {
  await writeFile(
    join(consumerDirectory, 'tsconfig.package-smoke.json'),
    `${JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          lib: ['ES2022', 'DOM'],
          typeRoots: [join(root, 'node_modules', '@types')],
          skipLibCheck: true,
          noEmit: true
        },
        include: ['package-type-consumer.ts']
      },
      null,
      2
    )}\n`
  )
  await writeFile(join(consumerDirectory, 'package-type-consumer.ts'), TYPE_CONSUMER)
  const executable = join(
    root,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'tsc.cmd' : 'tsc'
  )
  await runCommand({
    command: executable,
    args: ['--noEmit', '-p', 'tsconfig.package-smoke.json'],
    cwd: consumerDirectory,
    timeoutMs: 30_000
  })
}
