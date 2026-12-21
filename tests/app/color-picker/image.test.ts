import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import {
  chooseTab,
  escapePicker,
  dragTrack,
  inPicker,
  pickers,
  selectedPaint,
  selectNewRect,
  sizeTrack,
  toggleSwatch
} from '#tests/helpers/components/color-picker'
import { dragEvent, installPNGDecoder, PNG } from '#tests/helpers/components/images'
import { chooseOption, pressKey, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'
import { bindVueUseWindow } from '#tests/helpers/components/vueuse-window'

// Escape puts back a colour dragged in the picker, but a new image, scale mode, or turn is a step
// of its own that Escape keeps.

const teardown: (() => void)[] = []
beforeAll(() => {
  installDom()
  teardown.push(installPNGDecoder(), bindVueUseWindow())
})
afterAll(() => {
  for (const undo of teardown.splice(0).reverse()) undo()
  uninstallDom()
})

let mounted: { unmount(): void } | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

type PaintKind = 'fills' | 'strokes'

/**
 * A new rectangle's fill or stroke given an image through its picker, which is left open. The
 * file dialog is the app shell's: the image arrives as one dropped on the picker's well does.
 */
async function chooseImage(kind: PaintKind = 'fills') {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  selectNewRect(store)
  await panel.settle()
  if (kind === 'strokes') {
    pressMouse(button(section(panel.root, 'Stroke'), 'Add stroke'))
    await panel.settle()
  }
  await toggleSwatch(panel, kind)
  await chooseTab(panel, 'image')
  const well = inPicker('fill-picker-image-well')
  const transfer = new DataTransfer()
  transfer.items.add(new window.File([PNG], 'logo.png', { type: 'image/png' }))
  well.dispatchEvent(dragEvent('dragenter', transfer))
  well.dispatchEvent(dragEvent('dragover', transfer))
  well.dispatchEvent(dragEvent('drop', transfer))
  await until(panel, () => Boolean(selectedPaint(store, kind)?.imageHash), 'the dropped image')
  const paint = () => expectDefined(selectedPaint(store, kind), `${kind} paint`)
  return { panel, store, paint, image: { ...paint() } }
}

/** Closing the picker by its swatch keeps what it changed. */
async function reopenPicker(panel: Awaited<ReturnType<typeof chooseImage>>['panel']) {
  await toggleSwatch(panel)
  expect(pickers().length).toBe(0)
  await toggleSwatch(panel)
  expect(pickers().length).toBe(1)
}

test('Escape after choosing an image keeps the image fill', async () => {
  const { panel, paint, image } = await chooseImage()
  expect(image).toMatchObject({ type: 'IMAGE' })

  await escapePicker(panel)
  expect(pickers().length).toBe(0)
  expect(paint()).toEqual(image)
})

test('Escape after changing the scale mode keeps the new mode', async () => {
  const { panel, paint, image } = await chooseImage()
  await reopenPicker(panel)
  const mode = expectDefined(
    inPicker('fill-picker-image-well').parentElement
  ).querySelector<HTMLElement>('[role=combobox]')
  await chooseOption(panel, expectDefined(mode, 'scale mode select'), 'Fit')
  expect(paint()).toMatchObject({ imageScaleMode: 'FIT' })

  await escapePicker(panel)
  expect(pickers().length).toBe(0)
  expect(paint()).toEqual({ ...image, imageScaleMode: 'FIT' })
})

test('Escape after turning the image keeps the turn', async () => {
  const { panel, paint, image } = await chooseImage()
  await reopenPicker(panel)
  pressMouse(inPicker('fill-picker-rotate-image'))
  await settleFully(panel)
  expect(paint()).toMatchObject({ imageRotation: 90 })

  await escapePicker(panel)
  expect(pickers().length).toBe(0)
  expect(paint()).toEqual({ ...image, imageRotation: 90 })
})

test('Escape after choosing an image for a stroke keeps the image stroke', async () => {
  const { panel, paint, image } = await chooseImage('strokes')
  expect(image).toMatchObject({ type: 'IMAGE' })

  await escapePicker(panel)
  expect(pickers().length).toBe(0)
  expect(paint()).toEqual(image)
})

/** The adjustment slider `name`: its thumb, and its track sized to drag. */
function adjustmentSlider(name: string) {
  const track = inPicker(`fill-picker-${name.toLowerCase()}`)
  sizeTrack(track)
  const thumb = expectDefined(
    [...track.querySelectorAll<HTMLElement>('[role=slider]')].find(
      (element) => element.getAttribute('aria-label') === name
    ),
    `${name} thumb`
  )
  return { track, thumb }
}

/** A drag from `from` to `to`, each a value from -1 to 1 along the slider, whose middle is 0. */
function dragAdjustment(name: string, from: number, to: number) {
  dragTrack(adjustmentSlider(name).track, (from + 1) / 2, (to + 1) / 2, { steps: 8 })
}

test('a drag on an adjustment sets it, and lands on 0 near the middle, in one undo step', async () => {
  const { panel, store, paint } = await chooseImage()
  await reopenPicker(panel)
  const exposure = () => paint().filters?.exposure

  dragAdjustment('Exposure', 0, 0.58)
  await panel.settle()
  expect(exposure()).toBeCloseTo(0.58, 1)

  dragAdjustment('Exposure', 0.58, 0.03)
  await panel.settle()
  expect(exposure()).toBe(0)

  store.undo.undo()
  await panel.settle()
  expect(exposure()).toBeCloseTo(0.58, 1)

  await escapePicker(panel)
  expect(exposure()).toBeCloseTo(0.58, 1)
})

test('arrow keys step an adjustment by a hundredth of what Figma stores, ten with Shift', async () => {
  const { panel, paint } = await chooseImage()
  await reopenPicker(panel)

  const { thumb } = adjustmentSlider('Contrast')
  thumb.focus()
  pressKey(thumb, 'ArrowRight')
  await panel.settle()
  // Figma stores contrast at 0.3 of the plugin API's value, so a step is 0.01 / 0.3.
  expect(paint().filters?.contrast).toBeCloseTo(1 / 30, 4)
  pressKey(thumb, 'ArrowRight', { shiftKey: true })
  await panel.settle()
  expect(paint().filters?.contrast).toBeCloseTo(11 / 30, 4)

  const tint = adjustmentSlider('Tint').thumb
  tint.focus()
  pressKey(tint, 'ArrowLeft')
  await panel.settle()
  expect(paint().filters?.tint).toBeCloseTo(-0.01, 4)
})
