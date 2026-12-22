import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { RULER_SIZE } from '@open-pencil/core/constants'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import { appPreferences } from '@/app/settings/preferences/store'
import { closeTab } from '@/app/tabs'

import { mountAppKeyboard } from '#tests/helpers/components/app/keyboard'
import { closeCanvases, installCanvasDom, openCanvas } from '#tests/helpers/components/canvas-input'
import { show } from '#tests/helpers/components/canvas-view'
import { settleFully, wait } from '#tests/helpers/components/interact'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  closeMenus,
  menuEntry,
  mountMenuBar,
  mountZoomMenu,
  openDocumentTab,
  openMenuBarMenu,
  openZoomMenu
} from '#tests/helpers/components/view-menu'

beforeAll(installCanvasDom)
afterAll(uninstallDom)

const mounted: MountedComponent[] = []
let tabId: string | undefined
afterEach(async () => {
  for (const panel of mounted.splice(0)) panel.unmount()
  closeCanvases()
  if (tabId) void closeTab(tabId, 'discard')
  tabId = undefined
  appPreferences.value.editing.snapping.pixelGrid = true
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
})

/** A document in front of the window, with the app's keyboard bound over it. */
async function openDocument() {
  const store = createEditorStore()
  tabId = openDocumentTab(store)
  const keys = await mountAppKeyboard(store)
  mounted.push(keys.panel)
  return { store, keys }
}

/** The pixel grid's keys: Shift+' shows it, and Shift+⌘' snaps to it. */
const QUOTE = { key: '"', code: 'Quote' }

test('Shift+quote toggles the pixel grid, from the zoom menu too', async () => {
  const { store, keys } = await openDocument()
  expect(store.state.showPixelGrid).not.toBe(false)

  keys.press(QUOTE.key, QUOTE.code, { shiftKey: true })
  expect(store.state.showPixelGrid).toBe(false)
  keys.press(QUOTE.key, QUOTE.code, { shiftKey: true })
  expect(store.state.showPixelGrid).toBe(true)

  const zoom = await mountZoomMenu(store)
  mounted.push(zoom)
  await openZoomMenu(zoom)
  menuEntry('menuitem', 'Pixel grid').click()
  await settleFully(zoom)
  expect(store.state.showPixelGrid).toBe(false)
  await closeMenus(zoom)
})

test('Shift+Cmd+quote toggles snapping to the pixel grid', async () => {
  const { store, keys } = await openDocument()
  expect(store.state.snappingPreferences.pixelGrid).toBe(true)

  keys.pressMod(QUOTE.key, QUOTE.code, { shiftKey: true })
  expect(store.state.snappingPreferences.pixelGrid).toBe(false)
  keys.pressMod(QUOTE.key, QUOTE.code, { shiftKey: true })
  expect(store.state.snappingPreferences.pixelGrid).toBe(true)
})

test('the zoom menu toggles the rulers, shown or not', async () => {
  const { store } = await openDocument()
  const zoom = await mountZoomMenu(store)
  mounted.push(zoom)
  const shown = store.state.showRulers

  await openZoomMenu(zoom)
  const rulers = menuEntry('menuitem', /^Rulers\b/)
  rulers.click()
  await settleFully(zoom)
  expect(store.state.showRulers).toBe(!shown)
  rulers.click()
  await settleFully(zoom)
  expect(store.state.showRulers).toBe(shown)
  await closeMenus(zoom)
})

test('Shift+G and the View menu toggle layout guides', async () => {
  const { store, keys } = await openDocument()
  expect(store.state.showGuides).not.toBe(false)

  keys.press('G', 'KeyG', { shiftKey: true })
  expect(store.state.showGuides).toBe(false)

  const bar = await mountMenuBar(store)
  mounted.push(bar)
  await openMenuBarMenu(bar, 'View')
  const toggle = menuEntry('menuitemcheckbox', 'Layout guides')
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  toggle.click()
  await settleFully(bar)
  expect(store.state.showGuides).not.toBe(false)
  await closeMenus(bar)
})

test('hiding a guide cancels its drag even if it is shown again before release', async () => {
  const input = await openCanvas()
  const { store } = input
  show(store, { zoom: 1, panX: 0, panY: 0 })
  // The canvas has no layout here; the guides are found within the size the view has.
  Object.defineProperties(input.canvas, {
    clientWidth: { value: 800 },
    clientHeight: { value: 600 }
  })
  const guides = () => ({
    selected: store.state.guides.selected,
    guides: store.graph.getNode(store.state.currentPageId)?.guides
  })

  // A guide pulled out of the left ruler to x = 240.
  input.drag({ x: RULER_SIZE / 2, y: 150 }, { x: 240, y: 150 }, 10)
  const before = guides()
  expect(before.guides).toHaveLength(1)

  input.move(240, 150)
  input.down()
  input.move(250, 150)
  input.move(260, 150)
  input.move(280, 150)
  expect(input.input.drag.value?.type).toBe('guide')
  input.press('KeyG', { key: 'G', shiftKey: true })
  input.press('Delete')
  input.press('KeyG', { key: 'G', shiftKey: true })
  input.up()
  expect(guides()).toEqual({ selected: null, guides: expectDefined(before.guides) })
})
