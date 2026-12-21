import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { effectScope, watchEffect } from 'vue'

import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

let canvas: CanvasInput | undefined
afterEach(() => {
  canvas?.unmount()
  canvas = undefined
})

/** A canvas over a document of a grid of rectangles, as a busy page. */
async function openGrid(count = 200) {
  const store = createEditorStore()
  const columns = Math.ceil(Math.sqrt(count))
  for (let index = 0; index < count; index++) {
    store.graph.createNode('RECTANGLE', store.state.currentPageId, {
      x: (index % columns) * 60,
      y: Math.floor(index / columns) * 60,
      width: 50,
      height: 50
    })
  }
  canvas = await mountCanvasInput(store)
  return store
}

function wheel(init: WheelEventInit): WheelEvent {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
  // The window's wheel event carries the deltas, not the pointer or the keys held, nor Chromium's
  // legacy wheelDelta, three times the movement and opposite to it.
  Object.defineProperties(event, {
    ctrlKey: { value: init.ctrlKey ?? false },
    wheelDeltaX: { value: -3 * (init.deltaX ?? 0) },
    wheelDeltaY: { value: -3 * (init.deltaY ?? 0) },
    clientX: { value: init.clientX ?? 0 },
    clientY: { value: init.clientY ?? 0 }
  })
  canvas?.canvas.dispatchEvent(event)
  return event
}

const frame = () => wait(50)

test('rapid wheel events are coalesced into one zoom about the pointer', async () => {
  const store = await openGrid()
  const before = { ...store.state }
  const pointer = { clientX: 400, clientY: 300 }
  // The page point under the pointer, which a zoom about it leaves where it is.
  const under = () => ({
    x: (pointer.clientX - store.state.panX) / store.state.zoom,
    y: (pointer.clientY - store.state.panY) / store.state.zoom
  })
  const anchor = under()
  let flushes = 0
  store.onEditorEvent('viewport:changed', () => (flushes += 1))

  // Fifty pinch steps in one burst, as a trackpad delivers them between two frames.
  for (let step = 0; step < 50; step++) wheel({ deltaY: -5, ctrlKey: true, ...pointer })
  await frame()

  // One frame's worth of events is applied once.
  expect(flushes).toBe(1)
  expect(store.state.zoom).toBeGreaterThan(before.zoom)
  expect(store.state.zoom).toBeLessThan(256)
  expect(under().x).toBeCloseTo(anchor.x, 3)
  expect(under().y).toBeCloseTo(anchor.y, 3)
})

test('a wheel without Ctrl pans the page along the movement and leaves the zoom', async () => {
  const store = await openGrid()
  const { panX, panY, zoom } = store.state

  const event = wheel({ deltaX: 100, deltaY: 50, clientX: 400, clientY: 300 })
  await frame()

  expect(event.defaultPrevented).toBe(true)
  expect(store.state.panX).toBeLessThan(panX)
  expect(store.state.panY).toBeLessThan(panY)
  expect(store.state.zoom).toBe(zoom)
})

test('replacing the selection updates what watches it', async () => {
  const store = await openGrid(4)
  const [first] = store.graph.getChildren(store.state.currentPageId)
  const seen: number[] = []
  const scope = effectScope()
  scope.run(() => {
    watchEffect(() => seen.push(store.state.selectedIds.size))
  })
  try {
    store.select([first.id])
    await wait(0)
    expect(store.state.selectedIds.has(first.id)).toBe(true)

    store.clearSelection()
    await wait(0)
    expect(seen).toEqual([0, 1, 0])
  } finally {
    scope.stop()
  }
})
