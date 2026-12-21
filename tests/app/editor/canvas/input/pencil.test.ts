import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { show } from '#tests/helpers/components/canvas-view'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: CanvasInput

afterEach(() => canvas.unmount())

async function setup(): Promise<EditorStore> {
  const store = createEditorStore()
  await attachCanvas(store)
  canvas = await mountCanvasInput(store)
  show(store, { zoom: 1, panX: 0, panY: 0 })
  return store
}

function pencilState(store: EditorStore) {
  const vectors = store.graph
    .getChildren(store.state.currentPageId)
    .filter((node) => node.type === 'VECTOR')
    .map((node) => ({
      vertices: node.vectorNetwork?.vertices.length ?? 0,
      y: node.vectorNetwork?.vertices.map((vertex) => vertex.y),
      strokes: node.strokes.length,
      fills: node.fills.length
    }))
  return { tool: store.state.activeTool, selected: store.state.selectedIds.size, vectors }
}

test('Shift+P draws freehand strokes and stays on the pencil', async () => {
  const store = await setup()
  canvas.click(40, 40)
  canvas.press('KeyP', { shiftKey: true })

  canvas.move(120, 200)
  canvas.down()
  for (let i = 1; i <= 60; i++)
    canvas.move(120 + 5 * i, 200 + 40 * Math.sin((i / 60) * 2 * Math.PI))
  canvas.up()

  // Shift draws straight along the nearer axis.
  canvas.move(120, 320)
  canvas.down()
  canvas.hold('Shift')
  for (let step = 1; step <= 10; step++)
    canvas.move(120 + (180 * step) / 10, 320 + (30 * step) / 10)
  canvas.release('Shift')
  canvas.up()

  const state = pencilState(store)
  expect(state.tool).toBe('PENCIL')
  expect(state.selected).toBe(0)
  expect(state.vectors).toHaveLength(2)
  expect(state.vectors[0]).toMatchObject({ strokes: 1, fills: 0 })
  expect(state.vectors[0].vertices).toBeGreaterThan(2)
  expect(state.vectors[1]).toMatchObject({ vertices: 2, y: [0, 0] })
})

test('a click without dragging draws nothing', async () => {
  const store = await setup()
  canvas.click(40, 40)
  canvas.press('KeyP', { shiftKey: true })
  canvas.click(200, 200)
  expect(pencilState(store).vectors).toHaveLength(0)
})
