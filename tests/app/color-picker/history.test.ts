import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import {
  closeCanvases,
  installCanvasDom,
  openCanvas,
  type CanvasInput
} from '#tests/helpers/components/canvas-input'
import {
  chooseTab,
  dragTrack,
  moveTrack,
  pickers,
  selectedPaint,
  releaseTrack,
  selectNewRect,
  sliderTrack,
  toggleSwatch
} from '#tests/helpers/components/color-picker'
import { wait } from '#tests/helpers/components/interact'
import { byTestId } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { bindVueUseWindow } from '#tests/helpers/components/vueuse-window'

// Figma desktop 126 undoes with a colour picker open; other shortcuts still wait for it to close.
// Each press in the picker is one undo step and Escape closes it keeping its changes, except while
// a press is held, when Escape puts back only that press's change and leaves the picker open.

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
  closeCanvases()
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
})

/** A new rectangle selected with its fill picker open, beside the editor's canvas input. */
async function openPickerOnNewRect() {
  const store = createEditorStore()
  selectNewRect(store)
  const canvas: CanvasInput = await openCanvas(store, DesignPanel)
  await canvas.settle()
  await toggleSwatch(canvas)
  expect(byTestId('fill-picker-tab-solid')).toBeTruthy()
  const color = () => JSON.stringify(expectDefined(selectedPaint(store)).color)
  const press = async (key: string, init?: KeyboardEventInit) => {
    canvas.press(key, init)
    await canvas.settle()
  }
  const closeWithEscape = async () => {
    await press('Escape')
    await wait(30)
    await canvas.settle()
    expect(pickers().length).toBe(0)
  }
  return { store, canvas, color, press, closeWithEscape }
}

const hue = () => sliderTrack('color-slider-hue')

test('Cmd+Z undoes a colour change while the picker stays open', async () => {
  const { canvas, color } = await openPickerOnNewRect()

  const before = color()
  dragTrack(hue(), 0.65, 0.65, { steps: 1 })
  await canvas.settle()
  expect(color()).not.toBe(before)

  canvas.pressMod('KeyZ')
  await canvas.settle()
  expect(color()).toBe(before)
  expect(byTestId('fill-picker-tab-solid')).toBeTruthy()

  canvas.pressMod('KeyZ', { shiftKey: true })
  await canvas.settle()
  expect(color()).not.toBe(before)
  expect(byTestId('fill-picker-tab-solid')).toBeTruthy()
})

test('Cmd+Z undoes the first change of a document with no history', async () => {
  const { store, canvas, color } = await openPickerOnNewRect()
  store.undo.clear()
  const before = color()
  dragTrack(hue(), 0.65, 0.65, { steps: 1 })
  await canvas.settle()
  canvas.pressMod('KeyZ')
  await canvas.settle()
  expect(color()).toBe(before)
})

test('each drag in the picker is one undo step, and Escape keeps them', async () => {
  const { store, canvas, color, closeWithEscape } = await openPickerOnNewRect()
  store.undo.clear()
  const before = color()
  dragTrack(hue(), 0.2, 0.4)
  await canvas.settle()
  const first = color()
  dragTrack(hue(), 0.4, 0.7)
  await canvas.settle()
  const second = color()
  expect(first).not.toBe(before)
  expect(second).not.toBe(first)

  await closeWithEscape()
  expect(color()).toBe(second)
  canvas.pressMod('KeyZ')
  await canvas.settle()
  expect(color()).toBe(first)
  canvas.pressMod('KeyZ')
  await canvas.settle()
  expect(color()).toBe(before)
})

test('Escape during a drag puts back only that drag and leaves the picker open', async () => {
  const { store, canvas, color, press, closeWithEscape } = await openPickerOnNewRect()
  store.undo.clear()
  const before = color()
  dragTrack(hue(), 0.2, 0.4)
  await canvas.settle()
  const kept = color()
  const thumb = () => expectDefined(hueThumb(), 'hue thumb')
  const hueThumb = () => byTestId('color-slider-hue').querySelector('[role=slider]')
  const hueValue = () => Number(thumb().getAttribute('aria-valuenow'))
  const keptHue = hueValue()

  const track = hue()
  dragTrack(track, 0.4, 0.8, { release: false })
  await canvas.settle()
  expect(color()).not.toBe(kept)
  await press('Escape')
  expect(color()).toBe(kept)
  // What the press would still change before its release is dropped.
  for (const at of [0.85, 0.9]) moveTrack(track, at)
  releaseTrack(track, 0.9)
  await canvas.settle()
  expect(color()).toBe(kept)
  // The slider stops following the pointer, so its thumb stays where the colour is.
  expect(hueValue()).toBeCloseTo(keptHue, 6)
  expect(pickers().length).toBe(1)

  await closeWithEscape()
  canvas.pressMod('KeyZ')
  await canvas.settle()
  expect(color()).toBe(before)
})

test('Escape keeps a paint type chosen in the picker, which undoes as one step', async () => {
  const { store, canvas, closeWithEscape } = await openPickerOnNewRect()
  store.undo.clear()
  await chooseTab(canvas, 'gradient')
  expect(selectedPaint(store)?.type).toBe('GRADIENT_LINEAR')

  await closeWithEscape()
  expect(selectedPaint(store)?.type).toBe('GRADIENT_LINEAR')
  canvas.pressMod('KeyZ')
  await canvas.settle()
  expect(selectedPaint(store)?.type).toBe('SOLID')
})
