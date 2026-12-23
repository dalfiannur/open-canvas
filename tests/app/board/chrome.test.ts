import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { closeTab } from '@/app/tabs'
import DesignPanel from '@/components/DesignPanel.vue'
import WorkspacePill from '@/components/editor/WorkspacePill.vue'
import EditorToolbar from '@/components/toolbar/EditorToolbar.vue'

import { addStickyNotes, boardStore } from '#tests/helpers/components/board'
import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import { mountEditorCanvas, releaseEditorCanvas } from '#tests/helpers/components/editor-canvas'
import { settleFully, wait } from '#tests/helpers/components/interact'
import { mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import type { MountedComponent } from '#tests/helpers/components/mount'
import { section } from '#tests/helpers/components/query'
import {
  closeMenus,
  menuEntries,
  mountMenuBar,
  mountZoomMenu,
  openDocumentTab,
  openMenuBarMenu,
  openZoomMenu
} from '#tests/helpers/components/view-menu'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installCanvasDom)
afterAll(uninstallDom)

const mounted: MountedComponent[] = []
let tabId: string | undefined
afterEach(async () => {
  for (const panel of mounted.splice(0)) panel.unmount()
  if (tabId) void closeTab(tabId, 'discard')
  tabId = undefined
  releaseEditorCanvas()
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
})

async function mount(...args: Parameters<typeof mountInStore>): Promise<MountedComponent> {
  const panel = await mountInStore(...args)
  mounted.push(panel)
  await settleFully(panel)
  return panel
}

/** The menus a document offers for rulers: the View menu and the zoom menu, as names. */
async function rulerEntries(store: EditorStore) {
  const bar = await mountMenuBar(store)
  mounted.push(bar)
  await openMenuBarMenu(bar, 'View')
  const view = {
    comments: menuEntries('menuitemcheckbox', 'Comments').length,
    rulers: menuEntries('menuitemcheckbox', 'Rulers').length
  }
  await closeMenus(bar)
  const zoom = await mountZoomMenu(store)
  mounted.push(zoom)
  await openZoomMenu(zoom)
  const zoomMenu = {
    fit: menuEntries('menuitem', /^Zoom to fit/).length,
    rulers: menuEntries('menuitem', /^Rulers\b/).length
  }
  await closeMenus(zoom)
  return { view, zoom: zoomMenu }
}

// FigJam has no rulers, so a board offers none to turn on, in the View menu or the zoom menu.
test('a board offers no rulers', async () => {
  const store = await boardStore()
  tabId = openDocumentTab(store)

  expect(await rulerEntries(store)).toEqual({
    view: { comments: 1, rulers: 0 },
    zoom: { fit: 1, rulers: 0 }
  })
})

test('a design offers its rulers in the View menu and the zoom menu', async () => {
  const store = createEditorStore()
  tabId = openDocumentTab(store)

  expect(await rulerEntries(store)).toEqual({
    view: { comments: 1, rulers: 1 },
    zoom: { fit: 1, rulers: 1 }
  })
})

test('a board opens on the canvas and its tools, with the panels one click away', async () => {
  const store = await boardStore()
  // A board shows no panels as it opens; a design opens with them.
  expect(store.state.showUI).toBe(false)
  expect(createEditorStore().state.showUI).toBe(true)

  const toolbar = await mount(EditorToolbar, {}, store)
  expect(toolbar.root.querySelector('[data-test-id=toolbar]')).not.toBeNull()
  // No note is selected, so there is no panel to edit one from.
  const panels = await mount(DesignPanel, {}, store)
  expect(panels.root.querySelector('section[aria-label="Sticky note"]')).toBeNull()

  // The pill that stands in for the panels offers them with one click.
  let shown = 0
  const pill = await mount(
    WorkspacePill,
    { mode: 'collapsed', documentName: 'Board', shortcut: '', onShowUi: () => shown++ },
    store
  )
  const showUI = pill.root.querySelector<HTMLElement>('[data-test-id=editor-show-ui]')
  showUI?.click()
  expect(shown).toBe(1)
})

// Live-checked in FigJam: its toolbar has no context menu, and a board's tools are fixed.
test("a board's toolbar offers no customizing", async () => {
  const board = await mount(EditorToolbar, {}, await boardStore())
  const customizing = (panel: MountedComponent) => {
    panel.root
      .querySelector('[data-test-id=toolbar]')
      ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
    return settleFully(panel).then(() => document.querySelectorAll('[role=menu]').length)
  }
  expect(await customizing(board)).toBe(0)

  // A design's toolbar does: the same gesture opens its menu.
  const design = await mount(EditorToolbar, {}, createEditorStore())
  expect(await customizing(design)).toBe(1)
})

test('with the panels open, the note is edited from them instead', async () => {
  const store = await boardStore()
  await attachCanvas(store)
  const [note] = addStickyNotes(store, [{ x: 300, y: 200, text: 'Panels', author: 'Ada' }])
  store.select([note ?? ''])
  const canvas = await mountEditorCanvas(store)
  mounted.push(canvas)
  await settleFully(canvas)
  const toolbar = () => document.querySelector('[data-test-id=selection-toolbar]')
  // With the panels away, the canvas shows the note's controls over it.
  expect(store.state.showUI).toBe(false)
  expect(toolbar()).not.toBeNull()

  store.state.showUI = true
  const panels = await mount(DesignPanel, {}, store)
  await settleFully(canvas)
  expect(section(panels.root, 'Sticky note')).toBeDefined()
  expect(toolbar()).toBeNull()
})
