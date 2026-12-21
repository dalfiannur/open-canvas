import { afterAll, afterEach, beforeAll, expect, jest, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { layerNames, mountLayers, sizeLayersViewport } from '#tests/helpers/components/layers'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'

let restoreViewport: () => void
beforeAll(async () => {
  await loadCanvasResources()
  installDom()
  restoreViewport = sizeLayersViewport()
})
afterAll(async () => {
  restoreViewport()
  await uninstallDom()
})

let input: CanvasInput | undefined
let layers: MountedComponent | undefined
afterEach(() => {
  input?.unmount()
  layers?.unmount()
  input = undefined
  layers = undefined
  jest.useRealTimers()
})

test('undo after option-drag duplicate removes the copy', async () => {
  // The clock is the test's, as the browser spec's is: time passes only where it says so.
  jest.useFakeTimers()
  const store = createEditorStore()
  await attachCanvas(store)
  input = await mountCanvasInput(store)
  layers = await mountLayers(store)
  const canvas = input
  const list = layers
  const settle = async () => {
    await list.settle()
    jest.advanceTimersByTime(1)
    await list.settle()
  }
  const rectangleCount = () =>
    [...store.graph.nodes.values()].filter((node) => node.type === 'RECTANGLE').length
  const layerItems = async () => {
    await settle()
    return layerNames(list.root)
  }
  const historyState = () => ({
    canUndo: store.undo.canUndo,
    canRedo: store.undo.canRedo,
    undoLabel: store.undo.undoLabel,
    redoLabel: store.undo.redoLabel
  })

  canvas.draw('KeyR', 120, 120, 120, 90)
  expect(rectangleCount()).toBe(1)

  canvas.hold('Alt')
  canvas.drag({ x: 180, y: 165 }, { x: 340, y: 165 })
  canvas.release('Alt')
  expect(rectangleCount()).toBe(2)
  expect(await layerItems()).toEqual(['Rectangle 1', 'Rectangle 1'])

  canvas.pressMod('KeyZ')
  expect(rectangleCount()).toBe(1)
  expect(await layerItems()).toEqual(['Rectangle 1'])
  expect(historyState()).toMatchObject({ canRedo: true, redoLabel: 'Duplicate' })

  // Nothing the editor does later brings the undone state back.
  jest.advanceTimersByTime(1500)
  expect(rectangleCount()).toBe(1)
  expect(await layerItems()).toEqual(['Rectangle 1'])
  expect(historyState()).toMatchObject({ canRedo: true, redoLabel: 'Duplicate' })

  canvas.pressMod('KeyZ', { key: 'z', shiftKey: true })
  expect(rectangleCount()).toBe(2)
  expect(await layerItems()).toEqual(['Rectangle 1', 'Rectangle 1'])
  expect(historyState()).toMatchObject({ canUndo: true, undoLabel: 'Duplicate' })

  // Nothing the editor does later brings the undone state back.
  jest.advanceTimersByTime(1500)
  expect(rectangleCount()).toBe(2)
  expect(await layerItems()).toEqual(['Rectangle 1', 'Rectangle 1'])
  expect(historyState()).toMatchObject({ canUndo: true, undoLabel: 'Duplicate' })
})
