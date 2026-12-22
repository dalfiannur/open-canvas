import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import { mountAppKeyboard } from '#tests/helpers/components/app/keyboard'
import { until } from '#tests/helpers/components/app/shell'
import { pressKey } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

const mounted: MountedComponent[] = []
afterEach(() => {
  for (const panel of mounted.splice(0)) panel.unmount()
})

async function openDocument() {
  const store = createEditorStore()
  store.setViewportSize(1000, 700)
  const keys = await mountAppKeyboard(store)
  mounted.push(keys.panel)
  return { store, keys }
}

/** A frame with three children, the frame selected; the children are listed bottom to top. */
async function openFrameWithChildren() {
  const { store, keys } = await openDocument()
  const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 300
  })
  const children = ['Bottom', 'Middle', 'Top'].map(
    (name, index) =>
      store.graph.createNode('RECTANGLE', frame.id, {
        name,
        x: 20 + index * 60,
        y: 20,
        width: 40,
        height: 40
      }).id
  )
  store.select([frame.id])
  return { store, keys, frameId: frame.id, children }
}

const selected = (store: { state: { selectedIds: ReadonlySet<string> } }) => [
  ...store.state.selectedIds
]

test('Enter, Shift+Enter, Tab, and Shift+Tab move through the layer tree', async () => {
  const { store, keys, frameId, children } = await openFrameWithChildren()
  const [bottom, middle, top] = children

  keys.press('Enter', 'Enter')
  expect(new Set(selected(store))).toEqual(new Set(children))

  keys.press('Enter', 'Enter', { shiftKey: true })
  expect(selected(store)).toEqual([frameId])

  // Tab steps through siblings only where nothing on the page holds focus: the body.
  store.select([top])
  pressKey(document.body, 'Tab')
  expect(selected(store)).toEqual([middle])
  pressKey(document.body, 'Tab', { shiftKey: true })
  expect(selected(store)).toEqual([top])
  pressKey(document.body, 'Tab', { shiftKey: true })
  expect(selected(store)).toEqual([bottom])

  keys.press('\\', 'Backslash')
  expect(selected(store)).toEqual([frameId])
})

test('Tab leaves focus to the page while a panel control holds it', async () => {
  const { store, children } = await openFrameWithChildren()
  const [, middle, top] = children
  store.select([top])
  const control = document.createElement('button')
  document.body.append(control)
  control.focus()

  const tabbed = pressKey(control, 'Tab')

  // The browser moves focus on, and the layers stay as they were.
  expect(tabbed.defaultPrevented).toBe(false)
  expect(selected(store)).toEqual([top])
  expect(pressKey(document.body, 'Tab').defaultPrevented).toBe(true)
  expect(selected(store)).toEqual([middle])
  control.remove()
})

test('N and Shift+N zoom to the next and previous top-level frame', async () => {
  const { store, keys } = await openDocument()
  const frames = [0, 600].map(
    (x) =>
      store.graph.createNode('FRAME', store.state.currentPageId, {
        x,
        y: 0,
        width: 200,
        height: 200
      }).id
  )

  keys.press('n', 'KeyN')
  expect(selected(store)).toEqual([frames[0]])
  keys.press('n', 'KeyN')
  expect(selected(store)).toEqual([frames[1]])
  keys.press('N', 'KeyN', { shiftKey: true })
  expect(selected(store)).toEqual([frames[0]])
})

test('Page Down and Page Up switch pages', async () => {
  const { store, keys } = await openDocument()
  const first = store.state.currentPageId
  const second = store.graph.addPage('Second').id

  keys.press('PageDown', 'PageDown')
  await until(() => store.state.currentPageId === second)
  keys.press('PageUp', 'PageUp')
  await until(() => store.state.currentPageId === first)

  expect(store.state.currentPageId).toBe(first)
})

test('Shift+0 zooms to 100%', async () => {
  const { store, keys } = await openDocument()
  store.state.zoom = 2

  keys.press(')', 'Digit0', { shiftKey: true })

  expect(store.state.zoom).toBe(1)
})
