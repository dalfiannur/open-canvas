import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { closeTab } from '@/app/tabs'

import {
  addStickyNotes,
  boardStore,
  fillHex,
  menuChoice,
  mountToolbar,
  pageLayerTypes,
  selectedFill,
  type ToolbarOnCanvas
} from '#tests/helpers/components/board'
import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { at, show } from '#tests/helpers/components/canvas-view'
import { settleFully } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { openDocumentTab } from '#tests/helpers/components/view-menu'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'

beforeAll(async () => {
  await loadCanvasResources()
  installDom()
})
afterAll(uninstallDom)

let toolbar: ToolbarOnCanvas | undefined
let input: CanvasInput | undefined
let tabId: string | undefined
afterEach(() => {
  toolbar?.panel.unmount()
  input?.unmount()
  input?.store.dispose()
  if (tabId) void closeTab(tabId, 'discard')
  toolbar = input = tabId = undefined
})

/** A board with the toolbar over its canvas; `following` lets the canvas input's drag steer it. */
async function openBoard(following = false) {
  const store = await boardStore()
  tabId = openDocumentTab(store)
  if (following) {
    await attachCanvas(store)
    input = await mountCanvasInput(store)
  }
  return store
}

async function showToolbar(store: EditorStore) {
  toolbar = await mountToolbar(store, input)
  return toolbar
}

function bar(): ToolbarOnCanvas {
  if (!toolbar) throw new Error('The toolbar is not mounted')
  return toolbar
}

async function pick(role: 'radio' | 'menuitemradio', name: string) {
  const menu = bar().openMenu()
  if (!menu) throw new Error('No toolbar menu is open')
  menuChoice(menu, role, name).click()
  await settleFully(bar().panel)
}

test("a selected note offers FigJam's choices over the canvas", async () => {
  const store = await openBoard()
  const [note] = addStickyNotes(store, [{ x: 300, y: 200, text: 'Toolbar', author: 'Ada' }])
  store.select([note ?? ''])
  await showToolbar(store)
  expect(bar().toolbar()?.getAttribute('data-kind')).toBe('sticky')

  await bar().open('toolbar-color')
  await pick('radio', 'Yellow')
  expect(fillHex(store, note ?? '')).toBe('#ffe299')
})

// Measured in FigJam: text takes a palette colour as is, a section a pale tint of it.
test('text and sections take their colour from the toolbar', async () => {
  const store = await openBoard()
  const text = store.createShape('TEXT', 300, 200, 200, 40)
  store.graph.updateNode(text, { text: 'Board text' })
  store.select([text])
  await showToolbar(store)

  await bar().open('toolbar-color')
  await pick('radio', 'Red')
  expect(selectedFill(store)).toEqual([242, 72, 34])

  store.select([store.createShape('SECTION', 300, 300, 400, 300)])
  await settleFully(bar().panel)
  expect(bar().toolbar()?.getAttribute('data-kind')).toBe('section')
  await bar().open('toolbar-color')
  await pick('radio', 'Red')
  expect(selectedFill(store)).toEqual([255, 226, 224])
})

// Measured in FigJam: a pick closes its menu, but a line colour leaves the line menu open.
test('a toolbar menu closes on a pick, and the line menu stays for its colours', async () => {
  const store = await openBoard()
  store.select([store.createShape('SECTION', 300, 200, 400, 300)])
  await showToolbar(store)

  await bar().open('toolbar-color')
  await pick('radio', 'Blue')
  expect(bar().openMenu()).toBeNull()

  await bar().open('toolbar-line-style')
  await pick('radio', 'Red')
  expect(bar().openMenu()).not.toBeNull()
  await pick('menuitemradio', 'Dashed')
  expect(bar().openMenu()).toBeNull()
})

test('several layers wrap into a new section from the toolbar', async () => {
  const store = await openBoard()
  const notes = addStickyNotes(store, [
    { x: 300, y: 200, text: 'One', author: 'Ada' },
    { x: 600, y: 200, text: 'Two', author: 'Ada' }
  ])
  store.select(store.graph.getChildren(store.state.currentPageId).map((node) => node.id))
  expect(store.state.selectedIds.size).toBe(notes.length)
  await showToolbar(store)

  const wrap = document.querySelector<HTMLElement>('[data-property=toolbar-wrap-section]')
  if (!wrap) throw new Error('No wrap-in-section button')
  wrap.click()
  await settleFully(bar().panel)
  expect(pageLayerTypes(store)).toEqual(['SECTION'])
})

test('the controls step aside while a note is dragged', async () => {
  const store = await openBoard(true)
  show(store, { zoom: 1, panX: 100, panY: 100 })
  const [note] = addStickyNotes(store, [{ x: 300, y: 200, text: 'Drag', author: 'Ada' }])
  if (!note || !input) throw new Error('Missing note or canvas input')
  const start = at(store, note, 20, 20)
  input.click(start.x, start.y)
  expect([...store.state.selectedIds]).toEqual([note])
  await showToolbar(store)
  expect(bar().toolbar()).not.toBeNull()

  input.move(start.x, start.y)
  input.down()
  input.move(start.x + 20, start.y + 10)
  input.move(start.x + 80, start.y + 40)
  expect(input.input.drag.value?.type).toBe('move')
  await settleFully(bar().panel)
  expect(bar().toolbar()).toBeNull()

  input.up()
  await settleFully(bar().panel)
  expect(bar().toolbar()).not.toBeNull()
})
