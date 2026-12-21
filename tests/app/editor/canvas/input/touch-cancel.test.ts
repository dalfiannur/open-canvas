import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { touch } from '#tests/helpers/components/canvas-view'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: CanvasInput

afterEach(() => canvas.unmount())

async function setup() {
  const store = createEditorStore()
  await attachCanvas(store)
  canvas = await mountCanvasInput(store)
  return store
}

const layerTypes = (store: EditorStore) =>
  store.graph.getChildren(store.state.currentPageId).map((node) => node.type)

test('touch cancellation discards a rectangle in progress', async () => {
  const store = await setup()
  canvas.press('KeyR')
  const start = { x: 200, y: 160 }
  const end = { x: 280, y: 220 }

  expect(layerTypes(store)).toEqual([])
  expect(store.undo.undoLabel).toBeNull()
  touch(canvas.canvas, 'touchstart', [start])
  touch(canvas.canvas, 'touchmove', [end])
  touch(canvas.canvas, 'touchcancel', [])
  expect(layerTypes(store)).toEqual([])
  expect(store.undo.undoLabel).toBeNull()

  canvas.press('KeyR')
  touch(canvas.canvas, 'touchstart', [start])
  touch(canvas.canvas, 'touchmove', [end])
  touch(canvas.canvas, 'touchend', [])
  expect(layerTypes(store)).toEqual(['RECTANGLE'])
  expect(store.undo.undoLabel).not.toBeNull()
})

test('touch cancellation clears the selection marquee', async () => {
  const store = await setup()
  const start = { x: 160, y: 140 }
  const end = { x: 260, y: 230 }

  expect(store.state.marquee).toBeNull()
  touch(canvas.canvas, 'touchstart', [start])
  touch(canvas.canvas, 'touchmove', [end])
  expect(store.state.marquee).not.toBeNull()
  touch(canvas.canvas, 'touchcancel', [])
  expect(store.state.marquee).toBeNull()
})
