import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import { toggleSwatch } from '#tests/helpers/components/color-picker'
import { pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { byTestId } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import {
  closeToolCanvases,
  openToolCanvas,
  type ToolCanvas
} from '#tests/helpers/components/tool-canvas'
import { bindVueUseWindow } from '#tests/helpers/components/vueuse-window'

const SOURCE = { r: 1, g: 0, b: 0, a: 1 }
const TARGET = { r: 0.2, g: 0.4, b: 0.8, a: 1 }

const teardown: (() => void)[] = []
beforeAll(async () => {
  await installCanvasDom()
  teardown.push(bindVueUseWindow())
})
afterAll(() => {
  for (const undo of teardown.splice(0)) undo()
  uninstallDom()
})
afterEach(async () => {
  closeToolCanvases()
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
})

/** The layer's top paint of the kind, which the eyedropper replaces. */
function topPaint(store: EditorStore, id: string, kind: 'fills' | 'strokes') {
  const paint = store.graph.getNode(id)?.[kind].at(-1)
  return paint?.type === 'SOLID' ? { color: paint.color } : null
}

function paintFill(store: EditorStore, id: string, color: Color) {
  store.updateNodeWithUndo(id, { fills: [{ type: 'SOLID', color, opacity: 1, visible: true }] })
}

const selectedId = (store: EditorStore) => [...store.state.selectedIds][0] ?? null

/**
 * A red source rectangle left of a blue target rectangle, drawn with the rectangle tool on a
 * canvas beside the Design panel; the target ends up selected.
 */
async function sourceAndTarget() {
  const store = createEditorStore()
  const canvas = await openToolCanvas(store, DesignPanel)
  canvas.draw('KeyR', 100, 120, 100, 100)
  const source = expectDefined(selectedId(store), 'source rectangle')
  paintFill(store, source, SOURCE)
  canvas.draw('KeyR', 300, 120, 100, 100)
  const target = expectDefined(selectedId(store), 'target rectangle')
  paintFill(store, target, TARGET)
  await settleFully(canvas)
  return { store, canvas, source, target }
}

/** Opens the first fill's picker and presses its eyedropper button, which it returns. */
async function startPickerSample(canvas: ToolCanvas) {
  await toggleSwatch(canvas)
  const pick = byTestId('color-eyedropper')
  pressMouse(pick)
  await settleFully(canvas)
  return pick
}

test('I then a click paints the selection with the sampled color in one undo step', async () => {
  const { store, canvas, target } = await sourceAndTarget()

  canvas.press('KeyI')
  canvas.click(150, 170)
  expect(topPaint(store, target, 'fills')).toEqual({ color: SOURCE })
  expect(selectedId(store)).toBe(target)
  expect(store.state.activeTool).toBe('SELECT')

  canvas.pressMod('KeyZ')
  expect(topPaint(store, target, 'fills')).toEqual({ color: TARGET })
})

test('Alt-click samples into the stroke and keeps the fill', async () => {
  const { store, canvas, target } = await sourceAndTarget()

  canvas.press('KeyI')
  canvas.hold('Alt')
  canvas.click(150, 170)
  canvas.release('Alt')

  expect(topPaint(store, target, 'strokes')).toEqual({ color: SOURCE })
  expect(topPaint(store, target, 'fills')).toEqual({ color: TARGET })
})

test('Escape leaves the eyedropper without changing the selection', async () => {
  const { store, canvas, target } = await sourceAndTarget()

  canvas.press('KeyI')
  expect(store.state.activeTool).toBe('EYEDROPPER')
  canvas.press('Escape')
  expect(store.state.activeTool).toBe('SELECT')
  // With the Move tool back, the same click selects the source rectangle instead of sampling it.
  canvas.click(150, 170)
  expect(selectedId(store)).not.toBe(target)
  expect(topPaint(store, target, 'fills')).toEqual({ color: TARGET })
})

test('I types a letter while editing text', async () => {
  const store = createEditorStore()
  const canvas = await openToolCanvas(store)
  canvas.press('KeyT')
  canvas.click(200, 300)
  await canvas.type('AIB')
  await canvas.pressText('Escape')

  expect(store.getSelectedNode()?.text).toBe('AIB')
  expect(store.state.activeTool).toBe('SELECT')
})

test('the color picker button samples the canvas and the picker stays open', async () => {
  const { store, canvas, target } = await sourceAndTarget()

  const pick = await startPickerSample(canvas)
  expect(pick.getAttribute('aria-pressed')).toBe('true')
  expect(store.state.activeTool).toBe('EYEDROPPER')
  canvas.click(150, 170)
  await settleFully(canvas)

  expect(topPaint(store, target, 'fills')).toEqual({ color: SOURCE })
  expect(pick.isConnected).toBe(true)
  expect(pick.getAttribute('aria-pressed')).toBe('false')
  expect(store.state.activeTool).toBe('SELECT')
})

test('a color sampled into the picker undoes and redoes as one step', async () => {
  const { store, canvas, target } = await sourceAndTarget()

  await startPickerSample(canvas)
  canvas.click(150, 170)
  await settleFully(canvas)
  expect(topPaint(store, target, 'fills')).toEqual({ color: SOURCE })

  canvas.pressMod('KeyZ')
  expect(topPaint(store, target, 'fills')).toEqual({ color: TARGET })
  canvas.pressMod('KeyZ', { shiftKey: true })
  expect(topPaint(store, target, 'fills')).toEqual({ color: SOURCE })
  await settleFully(canvas)
  expect(byTestId('color-eyedropper').isConnected).toBe(true)
})

test('pressing the picker button again stops sampling', async () => {
  const { store, canvas, target } = await sourceAndTarget()

  const pick = await startPickerSample(canvas)
  expect(pick.getAttribute('aria-pressed')).toBe('true')
  pressMouse(pick)
  await settleFully(canvas)

  expect(pick.getAttribute('aria-pressed')).toBe('false')
  expect(store.state.activeTool).toBe('SELECT')
  // The picker stays open, and the next canvas click samples nothing.
  expect(pick.isConnected).toBe(true)
  canvas.click(150, 170)
  expect(topPaint(store, target, 'fills')).toEqual({ color: TARGET })
})

test('closing the picker while it samples leaves the eyedropper', async () => {
  const { store, canvas, target } = await sourceAndTarget()

  const pick = await startPickerSample(canvas)
  expect(store.state.activeTool).toBe('EYEDROPPER')
  canvas.press('Escape')
  await wait(30)
  await settleFully(canvas)

  expect(pick.isConnected).toBe(false)
  expect(store.state.activeTool).toBe('SELECT')
  // The next click selects as usual instead of answering a request no picker waits on.
  canvas.click(150, 170)
  expect(selectedId(store)).not.toBe(target)
  expect(topPaint(store, target, 'fills')).toEqual({ color: TARGET })
})
