import { afterAll, afterEach, beforeAll, beforeEach, expect, jest, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createTab } from '@/app/tabs'
import TabBar from '@/components/tabs/TabBar.vue'

import { removeAllTabs } from '#tests/helpers/components/app-shell'
import { wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'

/** Too short a rest for the first card. */
const SHORT_REST_MS = 100

/** Past the wait before the first card, as the tab bar sets it. */
const PAST_OPEN_DELAY_MS = 400

beforeAll(installDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

let bar: MountedComponent | undefined
beforeEach(() => {
  jest.useFakeTimers()
})
afterEach(() => {
  jest.useRealTimers()
  bar?.unmount()
  bar = undefined
  removeAllTabs()
})

const card = () => document.querySelector<HTMLElement>('[data-test-id=tabbar-preview]')
const items = (panel: MountedComponent) => [
  ...panel.root.querySelectorAll<HTMLElement>('[data-slot=tab-item]')
]

/** A mouse pointer coming onto, or leaving, an element: what the tab bar's preview listens to. */
function pointer(target: Element, type: 'pointerenter' | 'pointerleave' | 'pointerdown') {
  target.dispatchEvent(
    new PointerEvent(type, { pointerType: 'mouse', bubbles: type !== 'pointerenter' })
  )
}

async function rest(panel: MountedComponent) {
  jest.advanceTimersByTime(PAST_OPEN_DELAY_MS)
  await panel.settle()
}

test('a document tab previews after a rest, and the card follows along the tabs', async () => {
  const [drawn, empty] = [createTab(), createTab()]
  drawn.store.createShape('RECTANGLE', 200, 200, 300, 200)
  bar = await mountInStore(TabBar, {}, empty.store)
  drawn.store.renameDocument('Drawn')
  await bar.settle()
  const panel = bar
  const list = expectDefined(panel.root.querySelector<HTMLElement>('[role=tablist]'))
  // Home, when an earlier file left it, has no card; the documents' tabs are found by name.
  const tabNamed = (name: string) =>
    expectDefined(items(panel).find((item) => item.textContent?.includes(name)))
  const [drawnTab, emptyTab] = [tabNamed('Drawn'), tabNamed('Untitled')]

  // The first card waits for the pointer to rest.
  pointer(drawnTab, 'pointerenter')
  await bar.settle()
  expect(card()).toBeNull()
  jest.advanceTimersByTime(SHORT_REST_MS)
  await bar.settle()
  expect(card()).toBeNull()
  await rest(bar)
  expect(card()).not.toBeNull()
  expect(card()?.querySelector('[data-slot=name]')?.textContent).toBe('Drawn')
  // The drawn document's card says when it was edited.
  expect(card()?.querySelector('[data-slot=metadata]')?.textContent).not.toBe('')

  // Along the tabs the same card swaps to the empty document at once, which has no cover yet.
  pointer(emptyTab, 'pointerenter')
  await bar.settle()
  expect(card()?.querySelector('[data-slot=name]')?.textContent).toBe('Untitled')
  expect(card()?.querySelector('img')).toBeNull()

  // Leaving the tabs puts the card away, and the next one waits again.
  pointer(list, 'pointerleave')
  await bar.settle()
  expect(card()).toBeNull()
  pointer(drawnTab, 'pointerenter')
  await bar.settle()
  expect(card()).toBeNull()
  await rest(bar)
  expect(card()).not.toBeNull()

  // A press puts the card away.
  pointer(list, 'pointerdown')
  await bar.settle()
  expect(card()).toBeNull()
})
