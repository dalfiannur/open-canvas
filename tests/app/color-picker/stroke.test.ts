import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { Stroke } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import {
  chooseFormat,
  chooseTab,
  clickSlider,
  escapePicker,
  pickers,
  selectedPaint,
  selectNewRect,
  toggleSwatch
} from '#tests/helpers/components/color-picker'
import { settleFully } from '#tests/helpers/components/interact'
import { byTestId } from '#tests/helpers/components/libraries'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: { unmount(): void } | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** The Design panel over a new rectangle with a stroke, the stroke's picker open. */
async function openStrokePicker() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const id = selectNewRect(store)
  await panel.settle()
  button(section(panel.root, 'Stroke'), 'Add stroke').click()
  await panel.settle()
  const stroke = () => expectDefined(selectedPaint(store, 'strokes'), 'selected stroke')
  return { panel, store, id, stroke, open: () => toggleSwatch(panel, 'strokes') }
}

const rgb = (paint: { color: Color }) =>
  JSON.stringify([paint.color.r, paint.color.g, paint.color.b])

test('stroke picker updates stroke color on a rectangle', async () => {
  const { panel, stroke, open } = await openStrokePicker()
  const before = rgb(stroke())
  await open()
  expect(pickers()).toHaveLength(1)

  await clickSlider(panel, 'color-slider-hue', 0.7)

  expect(rgb(stroke())).not.toBe(before)
})

test('stroke picker alpha slider updates stroke opacity and alpha', async () => {
  const { panel, stroke, open } = await openStrokePicker()
  await open()

  await clickSlider(panel, 'color-slider-alpha', 0.25)

  expect(stroke().opacity).toBeLessThan(1)
  expect(stroke().color.a).toBeCloseTo(stroke().opacity, 3)
})

test('stroke picker hsb saturation and brightness sliders update the stroke color of a card', async () => {
  const { panel, store, id, stroke, open } = await openStrokePicker()
  const lightStroke: Stroke = {
    type: 'SOLID',
    color: { r: 0.9, g: 0.9, b: 0.92, a: 1 },
    weight: 1,
    opacity: 1,
    visible: true,
    align: 'INSIDE'
  }
  store.updateNodeWithUndo(id, { strokes: [lightStroke] }, 'Add card stroke')
  await panel.settle()
  await open()
  await chooseFormat(panel, 'HSB')

  const beforeS = rgb(stroke())
  await clickSlider(panel, 'color-slider-hsb-s', 0.6)
  const afterS = rgb(stroke())
  expect(afterS).not.toBe(beforeS)

  await clickSlider(panel, 'color-slider-hsb-b', 0.2)
  expect(rgb(stroke())).not.toBe(afterS)
})

test('bound stroke picker is non-destructive, keeps a detaching edit on Escape, and undoes it in one step', async () => {
  const { panel, store, id, open } = await openStrokePicker()
  const collection = store.graph.createCollection('Colors')
  const variable = store.graph.createVariable('stroke-brand', 'COLOR', collection.id, {
    r: 0.9,
    g: 0.1,
    b: 0.2,
    a: 1
  })
  store.graph.bindVariable(id, 'strokes/0/color', variable.id)
  store.state.sceneVersion++
  await panel.settle()
  const paint = () => {
    const node = expectDefined(store.getNode(id), 'layer')
    return { color: node.strokes[0]?.color, binding: node.boundVariables['strokes/0/color'] }
  }
  const before = paint()
  expect(before.binding).toBeDefined()

  await open()
  expect(paint()).toEqual(before)

  await clickSlider(panel, 'color-slider-hue', 0.55)
  const edited = paint()
  expect(edited.binding).toBeUndefined()
  expect(edited.color).not.toEqual(before.color)

  await escapePicker(panel)
  expect(pickers()).toHaveLength(0)
  expect(paint()).toEqual(edited)

  store.undoAction()
  await settleFully(panel)
  expect(paint()).toEqual(before)
})

test('a stroke can be made a gradient and taken back to solid', async () => {
  const { panel, stroke, open } = await openStrokePicker()
  expect(stroke().type).toBe('SOLID')
  await open()
  expect(byTestId('fill-picker-tab-gradient')).toBeTruthy()

  await chooseTab(panel, 'gradient')

  const gradient = stroke()
  expect(gradient.type).toBe('GRADIENT_LINEAR')
  expect(gradient.gradientStops?.length).toBeGreaterThan(1)
  // The stroke keeps its geometry across the paint change.
  expect(gradient).toMatchObject({ weight: 1, align: 'INSIDE' })

  await chooseTab(panel, 'solid')

  expect(stroke().type).toBe('SOLID')
  expect(stroke()).toMatchObject({ weight: 1, align: 'INSIDE' })
})
