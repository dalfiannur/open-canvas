import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import AnimatePanel from '@/components/slides/animate/AnimatePanel.vue'

import { closeCanvases, installCanvasDom, openCanvas } from '#tests/helpers/components/canvas-input'
import {
  addAnimatedBox,
  animations,
  createDeck,
  dragRowOnto,
  layOutRows
} from '#tests/helpers/components/deck'
import {
  chooseOption,
  pressKey,
  pressMouse,
  settleFully,
  wait
} from '#tests/helpers/components/interact'
import { uninstallDom } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installCanvasDom)
afterAll(uninstallDom)
afterEach(async () => {
  closeCanvases()
  await wait(30)
})

/** A deck of one slide holding boxes animated in order, on the stage, beside the Animate tab. */
async function openAnimate(names: readonly string[]) {
  const { store, ids } = createDeck([1])
  const slide = expectDefined(ids[0], 'slide')
  const boxes = names.map((name) => addAnimatedBox(store, slide, name))
  store.focusSlide(slide)
  return { store, slide, boxes, mount: () => openCanvas(store, AnimatePanel) }
}

const steps = () => [...document.querySelectorAll<HTMLElement>('[data-test-id=animate-step]')]
const step = (index: number) => expectDefined(steps()[index], `step ${index}`)
const within = (root: ParentNode, selector: string) =>
  expectDefined(root.querySelector<HTMLElement>(selector), selector)

test("a step's settings open under its row and change its animation", async () => {
  const { store, slide, mount } = await openAnimate(['First', 'Second'])
  const canvas = await mount()
  await settleFully(canvas)
  expect(steps()).toHaveLength(2)

  pressMouse(within(step(1), '[data-property=animate-step-expand]'))
  await settleFully(canvas)
  const settings = within(step(1), '[data-slot=animation-settings]')
  pressMouse(button(within(settings, '[data-property=animate-layer-direction]'), 'Up'))
  await settleFully(canvas)
  await chooseOption(
    canvas,
    within(settings, '[data-property=animate-layer-trigger]'),
    'After previous'
  )
  expect(animations(store, slide)).toEqual([
    { name: 'First', style: 'SLIDE_FROM_LEFT', trigger: 'ON_CLICK' },
    { name: 'Second', style: 'SLIDE_FROM_BOTTOM', trigger: 'AFTER_PREVIOUS' }
  ])
  // The row says it plays after the step before it.
  expect(within(step(1), '[role=img]').getAttribute('aria-label')).toBe('After previous')

  pressMouse(within(step(0), '[data-test-id=animate-remove-animation]'))
  await settleFully(canvas)
  expect(animations(store, slide).map((entry) => entry.name)).toEqual(['Second'])
})

test('dragging a step reorders the build', async () => {
  const { store, slide, mount } = await openAnimate(['One', 'Two', 'Three'])
  const canvas = await mount()
  await settleFully(canvas)
  expect(steps()).toHaveLength(3)
  layOutRows(steps())

  await dragRowOnto(
    canvas,
    step(2),
    step(0),
    { x: 100, y: 4 },
    within(step(2), '[data-slot=content]')
  )

  expect(animations(store, slide).map((entry) => entry.name)).toEqual(['Three', 'One', 'Two'])
})

test('Play runs the build on the canvas and turns into Stop while it plays', async () => {
  const { store, slide, mount } = await openAnimate(['One'])
  const canvas = await mount()
  await settleFully(canvas)
  const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id=${id}]`)

  pressMouse(expectDefined(byTestId('animate-play'), 'Play'))
  await settleFully(canvas)
  expect(store.state.buildPreview?.slideId).toBe(slide)
  pressMouse(expectDefined(byTestId('animate-stop'), 'Stop'))
  await settleFully(canvas)
  expect(byTestId('animate-play')).not.toBeNull()
  expect(Boolean(store.state.buildPreview)).toBe(false)
})

test('ArrowUp and ArrowDown on a step move it earlier and later', async () => {
  const { store, slide, mount } = await openAnimate(['One', 'Two', 'Three'])
  const canvas = await mount()
  await settleFully(canvas)
  const names = () => animations(store, slide).map((entry) => entry.name)
  const press = async (key: string) => {
    pressKey(expectDefined(document.activeElement, 'focused step'), key)
    await settleFully(canvas)
  }

  within(step(2), '[data-property=animate-step-select]').focus()
  await press('ArrowUp')
  expect(names()).toEqual(['One', 'Three', 'Two'])
  // The step keeps the focus, so it moves on with the next press.
  await press('ArrowUp')
  expect(names()).toEqual(['Three', 'One', 'Two'])
  await press('ArrowUp')
  expect(names()).toEqual(['Three', 'One', 'Two'])
  await press('ArrowDown')
  expect(names()).toEqual(['One', 'Three', 'Two'])
})

test('a layer selected before the tab opens has its step open', async () => {
  const { store, boxes, mount } = await openAnimate(['Only'])
  store.select([expectDefined(boxes[0], 'box')])
  const canvas = await mount()
  await settleFully(canvas)

  expect(step(0).querySelector('[data-slot=animation-settings]')).not.toBeNull()
})

test('the Animate tab sets the transition of the slide on the stage', async () => {
  const { store, slide, mount } = await openAnimate([])
  const canvas = await mount()
  await settleFully(canvas)

  pressMouse(within(document, '[data-test-id=animate-add-transition]'))
  await settleFully(canvas)
  await chooseOption(canvas, within(document, '[data-property=animate-transition-style]'), 'Push')
  pressMouse(button(within(document, '[data-property=animate-transition-direction]'), 'Up'))
  await settleFully(canvas)

  expect(store.graph.getNode(slide)?.slide?.transition?.style).toBe('PUSH_FROM_BOTTOM')
})
