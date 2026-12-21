import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { RULER_SIZE } from '@open-pencil/core/constants'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { createZoomToolScene } from '#tests/helpers/canvas/zoom-tool/scene'
import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { holdKey, pageAt, releaseKey, show } from '#tests/helpers/components/canvas-view'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

const SIZE = { width: 1000, height: 600 }

let canvas: CanvasInput

afterEach(() => canvas.unmount())

async function setup(): Promise<EditorStore> {
  const store = createEditorStore()
  await attachCanvas(store)
  createZoomToolScene(store.graph, store.state.currentPageId)
  store.setViewportSize(SIZE.width, SIZE.height)
  canvas = await mountCanvasInput(store)
  // The canvas has no layout in happy-dom; guides are read within its size.
  Object.defineProperties(canvas.canvas, {
    clientWidth: { value: SIZE.width },
    clientHeight: { value: SIZE.height }
  })
  show(store, { zoom: 1, panX: 0, panY: 0 })
  return store
}

/** The view, and the page point under a canvas point. */
function view(store: EditorStore, sx = 0, sy = 0) {
  const { zoom, activeTool, selectedIds } = store.state
  return { zoom, tool: activeTool, selected: selectedIds.size, ...pageAt(store, sx, sy) }
}

test('holding Z zooms in on a click about the pointer, selecting nothing, and Alt zooms out', async () => {
  const store = await setup()
  holdKey('KeyZ')
  expect(view(store).tool).toBe('ZOOM')
  canvas.click(150, 120)
  expect(view(store, 150, 120)).toMatchObject({ zoom: 2, selected: 0, x: 150, y: 120 })
  canvas.hold('Alt')
  canvas.click(150, 120)
  canvas.release('Alt')
  expect(view(store, 150, 120)).toMatchObject({ zoom: 1, x: 150, y: 120 })
  releaseKey('KeyZ')
  expect(view(store).tool).toBe('SELECT')
})

test('a drag with Z held fits its box to the canvas, and finishes after Z is let go', async () => {
  const store = await setup()
  holdKey('KeyZ')
  canvas.move(100, 100)
  canvas.down()
  for (let step = 1; step <= 6; step++) canvas.move(100 + (100 * step) / 6, 100 + (50 * step) / 6)
  releaseKey('KeyZ')
  for (let step = 1; step <= 6; step++) canvas.move(200 + (100 * step) / 6, 150 + (50 * step) / 6)
  canvas.up()
  const after = view(store, SIZE.width / 2, SIZE.height / 2)
  expect(after.tool).toBe('SELECT')
  expect(after.zoom).toBeCloseTo(Math.min(SIZE.width / 200, SIZE.height / 100))
  expect(after.x).toBeCloseTo(200)
  expect(after.y).toBeCloseTo(150)
})

test('Alt pressed with the pointer still turns a drag outward, and Z let go under Alt ends the hold', async () => {
  const store = await setup()
  holdKey('KeyZ')
  canvas.move(100, 100)
  canvas.down()
  for (let step = 1; step <= 6; step++) canvas.move(100 + (200 * step) / 6, 100 + (100 * step) / 6)
  canvas.hold('Alt')
  canvas.up()
  expect(view(store).zoom).toBe(0.5)
  releaseKey('KeyZ', { altKey: true })
  canvas.release('Alt')
  expect(view(store).tool).toBe('SELECT')
})

test('a click with Z held on a guide zooms, leaving the guide unselected where it was', async () => {
  const store = await setup()
  const guides = () => ({
    selected: store.state.guides.selected,
    guides: store.graph.getNode(store.state.currentPageId)?.guides
  })
  canvas.drag({ x: RULER_SIZE / 2, y: 300 }, { x: 400, y: 300 }, 10)
  const before = guides()
  expect(before.guides).toHaveLength(1)
  holdKey('KeyZ')
  canvas.click(400, 300)
  releaseKey('KeyZ')
  expect(view(store).zoom).toBe(2)
  expect(guides()).toEqual({ ...before, selected: null })
})
