import { afterAll, afterEach, beforeAll, expect, mock, test } from 'bun:test'

import { defineComponent, h, type PropType } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'
import * as canvasSurface from '@open-pencil/vue/canvas/surface'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import PresentButton from '@/components/slides/present/PresentButton.vue'
import PresentView from '@/components/slides/present/PresentView.vue'

import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import {
  addAnimatedBox,
  addExitingBox,
  createDeck,
  placeOnSlide
} from '#tests/helpers/components/deck'
import { openPopup, pressKey, settleFully, wait } from '#tests/helpers/components/interact'
import { byRole, click, island, press } from '#tests/helpers/components/island/islands'
import { createSwitch, setSwitchBehaviour } from '#tests/helpers/components/island/scenes'
import { until } from '#tests/helpers/components/libraries'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

/** The surface module as it loaded, for `afterAll` to put back. */
const surface = { ...canvasSurface }

beforeAll(async () => {
  await installCanvasDom()
  // The presentation draws its slide on a WebGL canvas it starts without a way to fail, which
  // happy-dom cannot give; what the test checks is the deck's keys, not that drawing.
  // oxlint-disable-next-line @open-pencil/runtime/no-module-mocking -- Leaves the presentation's WebGL surface out, which a test window has none of; `afterAll` puts the module back.
  void mock.module('@open-pencil/vue/canvas/surface', () => ({
    ...surface,
    useCanvas: () => undefined
  }))
})
afterAll(async () => {
  // oxlint-disable-next-line @open-pencil/runtime/no-module-mocking -- Undoes the `beforeAll`.
  void mock.module('@open-pencil/vue/canvas/surface', () => surface)
  await uninstallDom()
})

let panel: MountedComponent | undefined
let store: EditorStore | undefined
afterEach(async () => {
  store?.stopPresenting()
  panel?.unmount()
  panel = undefined
  store?.dispose()
  store = undefined
  await wait(30)
})

/** The Present button and, while a deck is presented, the presentation, as the workspace lays them out. */
const Presenting = defineComponent({
  props: { store: { type: Object as PropType<EditorStore>, required: true } },
  setup(props) {
    return () =>
      h('div', [h(PresentButton), props.store.state.presentation ? h(PresentView) : null])
  }
})

async function mountPresenting(target: EditorStore) {
  store = target
  await attachCanvas(target)
  panel = await mountInStore(Presenting, { store: target }, target)
  await settleFully(panel)
  return panel
}

/** Presses a key on the window, as a keyboard does; the presentation hears it before anything else. */
function pressWindow(key: string) {
  const event = { key, code: key, bubbles: true, cancelable: true }
  window.dispatchEvent(new KeyboardEvent('keydown', event))
  window.dispatchEvent(new KeyboardEvent('keyup', event))
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id=${id}]`)

/** The slide on show and the steps of its build played. */
function where() {
  const status = store?.state.presentation
  return status && { index: status.index, played: status.played }
}

test('a deck plays its steps and slides from the keyboard, goes back, and ends on Escape', async () => {
  const deck = createDeck([3])
  const [first] = deck.ids
  addAnimatedBox(deck.store, expectDefined(first, 'first slide'))
  deck.store.select([expectDefined(first, 'first slide')])
  const mounted = await mountPresenting(deck.store)

  await openPopup(mounted, expectDefined(byTestId('slides-present'), 'Present button'))
  pressKey(expectDefined(byTestId('slides-present-start'), 'Present from start'), 'Enter')
  await settleFully(mounted)
  expect(byTestId('slides-presentation')).not.toBeNull()
  expect(where()).toEqual({ index: 0, played: 0 })

  pressWindow('ArrowRight')
  expect(where()).toEqual({ index: 0, played: 1 })
  pressWindow(' ')
  expect(where()).toEqual({ index: 1, played: 0 })
  pressWindow('ArrowLeft')
  expect(where()).toEqual({ index: 0, played: 1 })
  pressWindow('Escape')
  await settleFully(mounted)
  expect(byTestId('slides-presentation')).toBeNull()
  expect(where()).toBeNull()
})

test('a design has no Present button; only decks present', async () => {
  const design = await mountPresenting(createEditorStore())
  expect(byTestId('slides-present')).toBeNull()
  design.unmount()
  panel = undefined

  await mountPresenting(createDeck([1]).store)
  expect(byTestId('slides-present')).not.toBeNull()
})

test('a control on a slide stays live while the deck is presented', async () => {
  const { store: deck, ids } = createDeck([1])
  const first = expectDefined(ids[0], 'first slide')
  const switchIds = createSwitch(deck)
  setSwitchBehaviour(deck, switchIds.setId)
  placeOnSlide(deck, switchIds.instanceId, first, { x: 400, y: 300 })
  deck.present(first)
  const mounted = await mountPresenting(deck)
  const control = byRole(island(mounted, switchIds.instanceId), 'switch')
  expect(control.getAttribute('aria-checked')).toBe('false')

  await click(mounted, control)
  expect(control.getAttribute('aria-checked')).toBe('true')
  // The click worked the control; it did not move the deck on.
  expect(where()).toEqual({ index: 0, played: 0 })
  // Nor do keys pressed on it.
  await press(mounted, ' ', control)
  expect(control.getAttribute('aria-checked')).toBe('false')
  expect(where()).toEqual({ index: 0, played: 0 })
})

test('a control stays live once a layer beside it has animated away', async () => {
  const { store: deck, ids } = createDeck([2])
  const first = expectDefined(ids[0], 'first slide')
  const switchIds = createSwitch(deck, { nested: true })
  setSwitchBehaviour(deck, switchIds.setId)
  placeOnSlide(deck, switchIds.islandId, first, { x: 400, y: 300 })
  addExitingBox(deck, switchIds.islandId)
  deck.present(first)
  const mounted = await mountPresenting(deck)

  pressWindow('ArrowRight')
  await settleFully(mounted)
  expect(where()).toEqual({ index: 0, played: 1 })
  // The islands come back once the step has finished moving.
  await until(
    mounted,
    () => mounted.root.querySelector(`[data-island="${switchIds.islandId}"]`) !== null,
    'the live island to return'
  )
  const control = byRole(island(mounted, switchIds.islandId), 'switch')
  await click(mounted, control)
  expect(control.getAttribute('aria-checked')).toBe('true')
  expect(where()).toEqual({ index: 0, played: 1 })
  // The layer that left keeps its place in the live island but is not shown again.
  const leaving = expectDefined(
    island(mounted, switchIds.islandId).querySelector<HTMLElement>('[data-layer="Leaving"]'),
    'the layer that left'
  )
  expect(getComputedStyle(leaving).visibility).toBe('hidden')
})
