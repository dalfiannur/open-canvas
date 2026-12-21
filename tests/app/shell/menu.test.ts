import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { closeTab } from '@/app/tabs'

import { pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  closeMenus,
  menuEntry,
  mountMenuBar,
  openDocumentTab,
  openMenuBarMenu
} from '#tests/helpers/components/view-menu'

beforeAll(installDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

let bar: MountedComponent | undefined
let tabId = ''
afterEach(async () => {
  bar?.unmount()
  bar = undefined
  await closeTab(tabId, 'discard')
})

async function mountBar() {
  const store = createEditorStore()
  tabId = openDocumentTab(store)
  bar = await mountMenuBar(store)
  return { store, bar }
}

/** The labels of the open menu's entries, whole: a name and the shortcut after it. */
function openEntryLabels(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[role=menu] [role=menuitem]')].map(
    (entry) => entry.textContent ?? ''
  )
}

/** Opens `menu`, reads its entries, and closes it again. */
async function entriesOf(panel: MountedComponent, menu: string): Promise<string[]> {
  await openMenuBarMenu(panel, menu)
  const labels = openEntryLabels()
  await closeMenus(panel)
  return labels
}

/** Chooses an entry of the open menu as a click does, and lets what it runs finish. */
async function choose(panel: MountedComponent, name: string | RegExp) {
  pressMouse(menuEntry('menuitem', name))
  await settleFully(panel)
}

/** A rectangle drawn and selected, as the rectangle tool leaves it. */
function drawRect(store: EditorStore) {
  const id = store.createShape('RECTANGLE', 200, 200, 100, 100)
  store.select([id])
  return id
}

test('the menu bar offers every top-level menu', async () => {
  const { bar } = await mountBar()
  const menubar = bar.root.querySelector('[role=menubar]')
  expect(menubar).not.toBeNull()
  const labels = [...bar.root.querySelectorAll('[role=menubar] [role=menuitem]')].map(
    (trigger) => trigger.textContent
  )
  expect(labels).toEqual(['File', 'Edit', 'View', 'Object', 'Text', 'Arrange', 'Help'])
})

test.each([
  ['File', ['Open', 'Save', 'Save as']],
  ['Edit', ['Undo', 'Redo', 'Delete', 'Select all']],
  ['View', ['Zoom to fit', 'Zoom in', 'Zoom out']],
  ['Object', ['Group', 'Ungroup', 'Create component', 'Bring to front', 'Send to back']]
])('the %s menu shows its items', async (menu, expected) => {
  const { bar } = await mountBar()
  const labels = await entriesOf(bar, menu)
  for (const name of expected) expect(labels.some((label) => label.includes(name))).toBe(true)
})

test('Move to page is disabled without a selection', async () => {
  const { store, bar } = await mountBar()
  store.graph.addPage('Second page')

  await openMenuBarMenu(bar, 'Object')
  expect(menuEntry('menuitem', 'Move to page').hasAttribute('data-disabled')).toBe(true)
  await closeMenus(bar)

  drawRect(store)
  await openMenuBarMenu(bar, 'Object')
  expect(menuEntry('menuitem', 'Move to page').hasAttribute('data-disabled')).toBe(false)
})

test('Undo via the Edit menu works', async () => {
  const { store, bar } = await mountBar()
  drawRect(store)
  expect(store.state.selectedIds.size).toBe(1)

  await openMenuBarMenu(bar, 'Edit')
  expect(menuEntry('menuitem', /^Undo/).hasAttribute('data-disabled')).toBe(false)
  await choose(bar, /^Undo/)
  expect(store.state.selectedIds.size).toBe(0)

  await openMenuBarMenu(bar, 'Edit')
  expect(menuEntry('menuitem', /^Redo/).hasAttribute('data-disabled')).toBe(false)
})

test('Duplicate via the Edit menu works', async () => {
  const { store, bar } = await mountBar()
  drawRect(store)
  const before = store.graph.getChildren(store.state.currentPageId).length

  await openMenuBarMenu(bar, 'Edit')
  await choose(bar, /^Duplicate/)

  expect(store.graph.getChildren(store.state.currentPageId)).toHaveLength(before + 1)
})

test('Zoom to fit via the View menu works', async () => {
  const { store, bar } = await mountBar()
  await openMenuBarMenu(bar, 'View')
  await choose(bar, /^Zoom in/)
  const zoomed = store.state.zoom
  expect(zoomed).toBeGreaterThan(1)

  await openMenuBarMenu(bar, 'View')
  await choose(bar, /^Zoom to fit/)
  expect(store.state.zoom).not.toBe(zoomed)
})
