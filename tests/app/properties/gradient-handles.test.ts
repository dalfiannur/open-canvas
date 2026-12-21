import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { gradientHandles } from '@open-pencil/core/geometry'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import { createGradientScene } from '#tests/helpers/canvas/gradient/scene'
import {
  closeCanvases,
  installCanvasDom,
  openCanvas,
  type CanvasInput
} from '#tests/helpers/components/canvas-input'
import { show } from '#tests/helpers/components/canvas-view'
import { pressKey, pressMouse, wait } from '#tests/helpers/components/interact'
import { uninstallDom } from '#tests/helpers/components/mount'
import { button, propertyItems } from '#tests/helpers/components/query'

// Figma desktop 126: while a gradient's picker is open the canvas shows its handles. An end moves
// exactly with the pointer, a stop square slides its stop along the line, and pressing either
// keeps the picker open.

beforeAll(installCanvasDom)
afterAll(uninstallDom)

let canvas: CanvasInput | undefined
afterEach(async () => {
  closeCanvases()
  canvas = undefined
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
})

/** Lets Vue patch, then the timers Reka's popups defer to. */
async function settled() {
  const input = expectDefined(canvas)
  await input.settle()
  await wait(20)
  await input.settle()
}

/** Canvas coordinates of a point in the layer's own pixels, at 200% with the layer 100 px in. */
const point = (x: number, y: number) => ({ x: 100 + x * 2, y: 100 + y * 2 })

const bar = () => [
  ...(document
    .querySelector('[data-test-id=fill-picker-gradient-bar]')
    ?.querySelectorAll<HTMLElement>('[data-slot=stop]') ?? [])
]

function fill(store: EditorStore, nodeId: string) {
  const paint = store.graph.getNode(nodeId)?.fills[0]
  return paint
    ? { transform: paint.gradientTransform, stops: paint.gradientStops?.map((s) => s.position) }
    : null
}

/** A linear gradient's start and end in the layer's own pixels. */
function ends(store: EditorStore, nodeId: string) {
  const node = expectDefined(store.graph.getNode(nodeId), 'gradient layer')
  const transform = expectDefined(node.fills[0]?.gradientTransform, 'gradient transform')
  return gradientHandles('GRADIENT_LINEAR', transform, node.width, node.height)
}

/** The gradient layer selected, its fill's picker open, and the canvas input over the same store. */
async function openPicker() {
  const store = createEditorStore()
  const { nodeId } = createGradientScene(store.graph, store.state.currentPageId, 'GRADIENT_LINEAR')
  show(store, { zoom: 2, panX: 100, panY: 100 })
  store.select([nodeId])
  // The panel and the canvas share one app, so the open picker holds the keys as it does in the editor.
  canvas = await openCanvas(store, DesignPanel)
  await settled()
  const row = expectDefined(propertyItems(document.body, 'fills')[0], 'fill row')
  pressMouse(button(row, 'Fill'))
  await settled()
  expect(document.querySelector('[data-test-id=fill-picker-gradient-bar]')).not.toBeNull()
  expect(Boolean(store.state.gradientEdit)).toBe(true)
  return { store, nodeId }
}

async function closePicker(store: EditorStore) {
  pressKey(document.activeElement ?? document.body, 'Escape')
  await settled()
  expect(Boolean(store.state.gradientEdit)).toBe(false)
}

test('dragging an end dot moves that end, and closing the picker leaves one undo step', async () => {
  const { store, nodeId } = await openPicker()
  const input = expectDefined(canvas)
  const before = fill(store, nodeId)
  input.drag(point(200, 70), point(200, 10))

  // The end follows the pointer to (200, 10), within the half screen pixel it lands on; the start
  // stays at the left edge's middle.
  const { start, end } = ends(store, nodeId)
  expect(start.x).toBeCloseTo(0, 0)
  expect(start.y).toBeCloseTo(70, 0)
  expect(end.x).toBeCloseTo(200, 0)
  expect(end.y).toBeCloseTo(10, 0)
  expect(document.querySelector('[data-test-id=fill-picker-gradient-bar]')).not.toBeNull()

  // Shortcuts wait for open popovers to close; closing the picker also hides the handles.
  await closePicker(store)
  input.pressMod('KeyZ')
  expect(fill(store, nodeId)).toEqual(before)
})

test('Escape during a drag puts the gradient back and leaves the picker open', async () => {
  const { store, nodeId } = await openPicker()
  const input = expectDefined(canvas)
  const before = fill(store, nodeId)
  const end = point(200, 70)
  input.move(end.x, end.y)
  input.down()
  input.move(end.x, end.y - 60)
  input.move(end.x, end.y - 120)
  expect(fill(store, nodeId)).not.toEqual(before)

  input.press('Escape')
  input.up()
  await settled()
  expect(fill(store, nodeId)).toEqual(before)
  expect(document.querySelector('[data-test-id=fill-picker-gradient-bar]')).not.toBeNull()
  await closePicker(store)
})

test('dragging a stop square slides the stop and selects it in the picker', async () => {
  const { store, nodeId } = await openPicker()
  const input = expectDefined(canvas)
  // The middle stop's square sits above the line, half a square and the gap from it.
  const square = point(100, 70)
  const grip = { x: square.x, y: square.y - 18 }
  // Pressing the square selects its stop in the picker before it moves.
  input.move(grip.x, grip.y)
  input.down()
  expect(store.state.gradientEdit?.stop).toBe(1)
  input.move(grip.x + 50, grip.y)
  input.move(grip.x + 100, grip.y)
  input.up()
  await settled()

  const [first, moved, last] = fill(store, nodeId)?.stops ?? []
  expect([first, last]).toEqual([0, 1])
  // 50 layer pixels right of the middle, within the half screen pixel the pointer lands on.
  expect(moved).toBeCloseTo(0.75, 2)
  expect(store.state.gradientEdit?.stop).toBe(1)
  expect(bar()[1]?.hasAttribute('data-selected')).toBe(true)
  await closePicker(store)
})

test('selecting a stop in the picker selects its square on the canvas', async () => {
  const { store } = await openPicker()
  pressMouse(expectDefined(bar()[2], 'last stop'))
  await settled()
  expect(store.state.gradientEdit?.stop).toBe(2)
  await closePicker(store)
})
