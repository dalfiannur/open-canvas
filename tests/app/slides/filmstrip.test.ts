import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { closeCanvases, installCanvasDom, openCanvas } from '#tests/helpers/components/canvas-input'
import {
  createDeck,
  DeckChrome,
  deckNames,
  deckOrder,
  dragRowOnto,
  layOutRows
} from '#tests/helpers/components/deck'
import {
  openPopup,
  pressKey,
  pressMouse,
  settleFully,
  wait
} from '#tests/helpers/components/interact'
import { uninstallDom } from '#tests/helpers/components/mount'
import { optionMatching } from '#tests/helpers/components/query'

beforeAll(installCanvasDom)
afterAll(uninstallDom)
afterEach(async () => {
  closeCanvases()
  await wait(30)
})

/** The deck over a canvas beside the filmstrip, notes and Design panel. */
async function openDeck(sections: readonly number[]) {
  const { store, ids } = createDeck(sections)
  const canvas = await openCanvas(store, DeckChrome)
  await settleFully(canvas)
  return { store, ids, canvas }
}

const rows = () => [
  ...document.querySelectorAll<HTMLElement>('[data-test-id=slides-panel] [role=treeitem]')
]
const byTestId = (id: string) =>
  expectDefined(document.querySelector<HTMLElement>(`[data-test-id=${id}]`), id)

test('the filmstrip puts a slide on the stage, and switches between Slide and Grid view', async () => {
  const { store, ids, canvas } = await openDeck([3])
  expect(rows()).toHaveLength(3)

  pressMouse(expectDefined(rows()[1], 'second slide'))
  await settleFully(canvas)
  expect(store.state.focusedSlideId).toBeNull()
  pressMouse(byTestId('slides-toggle-view'))
  await settleFully(canvas)
  expect(store.state.focusedSlideId).toBe(ids[1])
  pressKey(expectDefined(rows()[1], 'second slide'), 'ArrowDown')
  await settleFully(canvas)
  expect(store.state.focusedSlideId).toBe(ids[2])
  pressMouse(byTestId('slides-toggle-view'))
  await settleFully(canvas)
  expect(store.state.focusedSlideId).toBeNull()
})

test('Shift+S adds a slide after the selected one, and undo takes it back', async () => {
  const { store, canvas } = await openDeck([2])
  pressMouse(expectDefined(rows()[0], 'first slide'))
  await settleFully(canvas)

  canvas.press('KeyS', { shiftKey: true })
  await settleFully(canvas)
  expect(rows()).toHaveLength(3)
  expect(deckNames(store)).toEqual([['1', '2', '3']])
  canvas.pressMod('KeyZ')
  await settleFully(canvas)
  expect(rows()).toHaveLength(2)
})

test('dragging a slide in the filmstrip moves it after the slide it is dropped on', async () => {
  const { store, ids, canvas } = await openDeck([3])
  layOutRows(rows())

  await dragRowOnto(
    canvas,
    expectDefined(rows()[0], 'first slide'),
    expectDefined(rows()[2], 'third slide'),
    {
      x: 40,
      y: 50
    }
  )

  expect(deckOrder(store)).toEqual([[ids[1], ids[2], ids[0]]])
})

test('folding a section hides all but its first slide, and unfolding shows them again', async () => {
  const { canvas } = await openDeck([1, 3])
  const toggles = () => document.querySelectorAll('[data-test-id=slides-section-toggle]')
  expect(toggles()).toHaveLength(1)

  pressMouse(byTestId('slides-section-toggle'))
  await settleFully(canvas)
  expect(rows()).toHaveLength(2)
  pressMouse(byTestId('slides-section-toggle'))
  await settleFully(canvas)
  expect(rows()).toHaveLength(4)
})

test('speaker notes are kept when the field is left, as one undo step', async () => {
  const { store, ids, canvas } = await openDeck([1])
  const [first] = ids
  store.focusSlide(first ?? null)
  await settleFully(canvas)
  const field = byTestId('slide-notes-field') as HTMLTextAreaElement
  const notes = () => store.graph.getNode(first ?? '')?.slide?.notes ?? ''

  field.focus()
  field.value = 'Open with the numbers'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.blur()
  await settleFully(canvas)
  expect(notes()).toBe('Open with the numbers')

  canvas.pressMod('KeyZ')
  await settleFully(canvas)
  expect(notes()).toBe('')
  expect((byTestId('slide-notes-field') as HTMLTextAreaElement).value).toBe('')
})

test('a slide size picked with nothing selected resizes every slide', async () => {
  const { store, ids, canvas } = await openDeck([1])
  store.select([])
  await settleFully(canvas)
  const picker = expectDefined(
    byTestId('slide-size').querySelector<HTMLElement>('[data-property=slide-size-preset]'),
    'size preset'
  )

  await openPopup(canvas, picker)
  const option = optionMatching(document, /^4:3/)
  for (const type of ['pointerdown', 'pointerup', 'click'])
    option.dispatchEvent(new PointerEvent(type, { button: 0, bubbles: true, cancelable: true }))
  await settleFully(canvas)

  const size = store.graph.getNode(ids[0] ?? '')
  expect([size?.width, size?.height]).toEqual([1440, 1080])
})
