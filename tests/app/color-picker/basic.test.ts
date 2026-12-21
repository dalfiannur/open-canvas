import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { parseOkHCLPayload } from '@open-pencil/scene-graph/color'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'

import {
  chooseFormat,
  chooseTab,
  clickSlider,
  gradientStops,
  openStopPicker,
  pickers,
  selectedPaint,
  selectNewRect,
  toggleSwatch
} from '#tests/helpers/components/color-picker'
import { pressKey, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { byTestId } from '#tests/helpers/components/libraries'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: { unmount(): void } | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** The Design panel over a new rectangle, its fill picker open. */
async function openPicker() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const id = selectNewRect(panel.store)
  await panel.settle()
  await toggleSwatch(panel)
  expect(pickers().length).toBe(1)
  const paint = () => expectDefined(selectedPaint(panel.store), 'selected fill')
  return { panel, store: panel.store, id, paint }
}

const rgb = (paint: { color: { r: number; g: number; b: number } }) =>
  JSON.stringify([paint.color.r, paint.color.g, paint.color.b])

/** The okhcl intent stored for the selected layer's first fill, or null. */
function fillOkHCL(store: EditorStore) {
  const id = [...store.state.selectedIds][0]
  const entry = store.graph
    .getNode(id)
    ?.pluginData.find((value) => value.pluginId === 'open-pencil' && value.key === 'okhcl')
  const payload = entry ? parseOkHCLPayload(entry.value) : null
  return payload?.kind === 'fill' && payload.index === 0 ? payload.color : null
}

test('rgb hue slider updates selected fill color', async () => {
  const { panel, paint } = await openPicker()
  const before = rgb(paint())
  await clickSlider(panel, 'color-slider-hue', 0.65)
  expect(rgb(paint())).not.toBe(before)
})

test('rgb alpha slider updates fill opacity and alpha', async () => {
  const { panel, paint } = await openPicker()
  await clickSlider(panel, 'color-slider-alpha', 0.3)
  expect(paint().opacity).toBeLessThan(1)
  expect(paint().color.a).toBeCloseTo(paint().opacity, 3)
})

test('hsl saturation slider changes saturation', async () => {
  const { panel, paint } = await openPicker()
  await chooseFormat(panel, 'HSL')
  const before = rgb(paint())
  await clickSlider(panel, 'color-slider-hsl-s', 0.2)
  expect(rgb(paint())).not.toBe(before)
})

test('hsl lightness slider changes color independently', async () => {
  const { panel, paint } = await openPicker()
  await chooseFormat(panel, 'HSL')
  const before = rgb(paint())
  await clickSlider(panel, 'color-slider-hsl-l', 0.8)
  expect(rgb(paint())).not.toBe(before)
})

test('hsb saturation and brightness sliders both affect fill color', async () => {
  const { panel, paint } = await openPicker()
  await chooseFormat(panel, 'HSB')

  const beforeS = rgb(paint())
  await clickSlider(panel, 'color-slider-hsb-s', 0.75)
  const afterS = rgb(paint())
  expect(afterS).not.toBe(beforeS)

  await clickSlider(panel, 'color-slider-hsb-b', 0.9)
  expect(rgb(paint())).not.toBe(afterS)
})

test('gradient stops support keyboard nudging and removal', async () => {
  const { panel } = await openPicker()
  await chooseTab(panel, 'gradient')
  expect(byTestId('fill-picker-tab-gradient').getAttribute('data-active')).toBe('true')
  pressMouse(byTestId('fill-picker-add-stop'))
  await panel.settle()

  const stops = gradientStops()
  expect(stops.length).toBe(3)
  const first = stops[0]
  first.focus()
  const before = Number(first.getAttribute('aria-valuenow'))
  pressKey(first, 'ArrowRight')
  await panel.settle()
  expect(gradientStops()[0].getAttribute('aria-valuenow')).toBe(String(Math.min(100, before + 1)))
  pressKey(gradientStops()[0], 'Delete')
  await panel.settle()
  expect(gradientStops().length).toBe(2)
})

test('okhcl channels preserve intent metadata while updating the fill', async () => {
  const { panel, store } = await openPicker()
  await chooseTab(panel, 'solid')
  await chooseFormat(panel, 'OkHCL')

  await clickSlider(panel, 'color-slider-okhcl-c', 0.6)
  const chromaIntent = fillOkHCL(store)
  expect(chromaIntent?.c).toBeGreaterThan(0)

  await clickSlider(panel, 'color-slider-okhcl-l', 0.75)
  const lightnessIntent = fillOkHCL(store)
  expect(lightnessIntent?.l).toBeCloseTo(0.75, 1)
  expect(lightnessIntent?.c).toBeCloseTo(chromaIntent?.c ?? 0, 3)
})

test('a gradient stop’s colour opens a picker beside this one, and one undo puts it back', async () => {
  const { panel, store } = await openPicker()
  await chooseTab(panel, 'gradient')
  expect(document.querySelector('[data-test-id="color-slider-hue"]')).toBeNull()
  const stops = () => selectedPaint(store)?.gradientStops ?? []
  expect(stops().length).toBe(2)
  store.undo.clear()
  const before = stops()

  await openStopPicker(panel, 'last')
  expect(pickers().length).toBe(2)

  await clickSlider(panel, 'color-slider-hue', 0.4)
  expect(stops()[1].color).not.toEqual(before[1].color)
  expect(stops()[0]).toEqual(before[0])

  pressKey(expectDefined(pickers()[1]), 'Escape')
  await settleFully(panel)
  pressKey(expectDefined(pickers()[0]), 'Escape')
  await settleFully(panel)
  store.undo.undo()
  await panel.settle()
  expect(stops()).toEqual(before)
})
