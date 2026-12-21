import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'

beforeAll(async () => {
  await loadCanvasResources()
  installDom()
})
afterAll(uninstallDom)

let input: CanvasInput | undefined
afterEach(() => {
  input?.unmount()
  input = undefined
})

/** An empty page with the canvas input bound to it, and what its layers are. */
async function emptyCanvas() {
  const store = createEditorStore()
  await attachCanvas(store)
  input = await mountCanvasInput(store)
  const pageChildren = () =>
    store.graph.getChildren(store.state.currentPageId).map((node) => ({
      id: node.id,
      type: node.type,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height
    }))
  return { canvas: input, pageChildren }
}

test('empty canvas', async () => {
  const { pageChildren } = await emptyCanvas()
  expect(pageChildren()).toEqual([])
})

test('draw rectangle', async () => {
  const { canvas, pageChildren } = await emptyCanvas()
  canvas.draw('KeyR', 100, 100, 200, 150)
  const [rectangle] = pageChildren()
  expect(rectangle).toMatchObject({ type: 'RECTANGLE', x: 100, y: 100, width: 200, height: 150 })
})

test('draw ellipse', async () => {
  const { canvas, pageChildren } = await emptyCanvas()
  canvas.draw('KeyO', 100, 100, 200, 150)
  const [ellipse] = pageChildren()
  expect(ellipse).toMatchObject({ type: 'ELLIPSE', x: 100, y: 100, width: 200, height: 150 })
})

test('draw rectangle then move it', async () => {
  const { canvas, pageChildren } = await emptyCanvas()
  canvas.draw('KeyR', 100, 100, 200, 150)
  canvas.pickTool('KeyV')
  canvas.drag({ x: 200, y: 175 }, { x: 400, y: 300 })
  const [moved] = pageChildren()
  expect(moved).toMatchObject({ type: 'RECTANGLE', x: 300, y: 225, width: 200, height: 150 })
})

test('draw and delete', async () => {
  const { canvas, pageChildren } = await emptyCanvas()
  canvas.draw('KeyR', 100, 100, 200, 150)
  canvas.press('Backspace')
  expect(pageChildren()).toEqual([])
})

test('draw and undo', async () => {
  const { canvas, pageChildren } = await emptyCanvas()
  canvas.draw('KeyR', 100, 100, 200, 150)
  canvas.pressMod('KeyZ')
  expect(pageChildren()).toEqual([])
})
