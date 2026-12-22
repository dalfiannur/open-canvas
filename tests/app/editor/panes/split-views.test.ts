import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h } from 'vue'

import { leafPaneIds } from '@/app/editor/panes/split-tree'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { closeTab } from '@/app/tabs'
import CanvasSplitNode from '@/components/canvas/CanvasSplitNode.vue'

import { mountAppKeyboard, type AppKeyboard } from '#tests/helpers/components/app/keyboard'
import { pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, popupEntry } from '#tests/helpers/components/query'
import {
  closeMenus,
  menuEntry,
  mountMenuBar,
  openDocumentTab,
  openMenuBarMenu,
  openZoomMenu
} from '#tests/helpers/components/view-menu'
import { loadCanvasResources } from '#tests/helpers/libraries/pixels'

beforeAll(async () => {
  await loadCanvasResources()
  installDom()
})
afterAll(uninstallDom)

const mounted: MountedComponent[] = []
let tabId: string | undefined
afterEach(async () => {
  for (const panel of mounted.splice(0)) panel.unmount()
  if (tabId) void closeTab(tabId, 'discard')
  tabId = undefined
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
})

interface Views {
  store: EditorStore
  keys: AppKeyboard
  panel: MountedComponent
  headers(): HTMLElement[]
  panes(): HTMLElement[]
  canvases(): HTMLElement[]
}

/**
 * The views of `store` as the editor shows them, each pane with its header and canvas. The
 * splitter that sizes panes needs a layout, so the panes stand side by side here.
 */
async function openViews(): Promise<Views> {
  const store = createEditorStore()
  tabId = openDocumentTab(store)
  const keys = await mountAppKeyboard(store)
  mounted.push(keys.panel)
  const Host = defineComponent({
    setup() {
      return () =>
        leafPaneIds(store.splitTree.value).map((paneId) =>
          h(CanvasSplitNode, { key: paneId, node: { type: 'pane', paneId } })
        )
    }
  })
  const panel = await mountInStore(Host, {}, store)
  mounted.push(panel)
  await settleFully(panel)
  const all = (selector: string) => [...panel.root.querySelectorAll<HTMLElement>(selector)]
  return {
    store,
    keys,
    panel,
    headers: () => all('[data-slot=canvas-pane-header]'),
    panes: () => all('[data-active-pane]'),
    canvases: () => all('canvas')
  }
}

/** Whether both lists hold the same elements, in order; a failed comparison of nodes prints the page. */
function sameElements(a: HTMLElement[], b: HTMLElement[]): boolean {
  return a.length === b.length && a.every((element, index) => element === b[index])
}

const zoomOf = (header: HTMLElement) =>
  header.querySelector('[data-test-id=zoom-dropdown-trigger]')?.textContent?.trim()

test('splits, activates, zooms, and closes independent canvas views', async () => {
  const views = await openViews()
  const { store, panel } = views
  expect(views.headers()).toHaveLength(0)
  store.createShape('RECTANGLE', 140, 180, 180, 120)

  const bar = await mountMenuBar(store)
  mounted.push(bar)
  await openMenuBarMenu(bar, 'View')
  menuEntry('menuitem', 'Split right').click()
  await settleFully(panel)
  await closeMenus(bar)

  expect(views.headers()).toHaveLength(2)
  const [, second] = views.headers()
  expect(second?.getAttribute('data-active')).toBe('true')
  expect(second?.textContent).toContain('Page 1')
  expect(second?.textContent).toContain('100%')
  expect(views.panes()).toHaveLength(2)
  expect(views.panes()[1]?.getAttribute('data-active-pane')).toBe('true')

  // A press in the first view makes it the active one.
  const [pane] = views.panes()
  pressMouse(pane as HTMLElement)
  await settleFully(panel)
  expect(views.panes()[0]?.getAttribute('data-active-pane')).toBe('true')
  expect(views.headers()[0]?.getAttribute('data-active')).toBe('true')

  // Each header shows its view's zoom and opens the zoom menu for that view.
  expect(zoomOf(views.headers()[0] as HTMLElement)).toBe(zoomOf(views.headers()[1] as HTMLElement))
  views.keys.pressMod('=', 'Equal')
  await settleFully(panel)
  expect(zoomOf(views.headers()[0] as HTMLElement)).not.toBe(
    zoomOf(views.headers()[1] as HTMLElement)
  )
  const secondZoom = views
    .headers()[1]
    ?.querySelector<HTMLElement>('[data-test-id=zoom-dropdown-trigger]')
  await openZoomMenu(panel, secondZoom ?? undefined)
  popupEntry('menuitem', 'Zoom to 50%').dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true })
  )
  await settleFully(panel)
  expect(zoomOf(views.headers()[1] as HTMLElement)).toBe('50%')
  expect(views.headers()[1]?.getAttribute('data-active')).toBe('true')
  expect(zoomOf(views.headers()[0] as HTMLElement)).not.toBe('50%')

  button(views.headers()[0] as HTMLElement, 'Close view').click()
  await settleFully(panel)
  expect(views.panes()).toHaveLength(1)
  expect(views.headers()).toHaveLength(0)
})

test('Shift+Cmd+Backslash splits the active view right', async () => {
  const views = await openViews()

  views.keys.pressMod('|', 'Backslash', { shiftKey: true })
  await settleFully(views.panel)
  expect(views.panes()).toHaveLength(2)
  expect(views.panes()[1]?.getAttribute('data-active-pane')).toBe('true')
})

// Split view keeps the panels, so the previewing view's header says it and leaves it.
test('previews the active view and shows it in that view header', async () => {
  const views = await openViews()
  const { store, panel } = views
  views.keys.pressMod('|', 'Backslash', { shiftKey: true })
  await settleFully(panel)
  const previewing = (header: HTMLElement | undefined) =>
    header?.querySelector('[data-test-id=pane-previewing]') ?? null

  store.togglePlay()
  await settleFully(panel)
  expect(previewing(views.headers()[1])).not.toBeNull()
  expect(previewing(views.headers()[0])).toBeNull()

  views.headers()[1]?.querySelector<HTMLElement>('[data-test-id=pane-leave-preview]')?.click()
  await settleFully(panel)
  expect(views.headers().map(previewing)).toEqual([null, null])
  expect(store.state.canvasView.id).not.toBe('play')

  store.togglePlay()
  store.togglePlay()
  await settleFully(panel)
  expect(views.headers().map(previewing)).toEqual([null, null])
})

test('keeps both views on screen while the editor UI is hidden', async () => {
  const views = await openViews()
  const { panel } = views
  views.keys.pressMod('|', 'Backslash', { shiftKey: true })
  await settleFully(panel)
  expect(views.canvases()).toHaveLength(4)
  const surfaces = views.canvases()

  views.keys.pressMod('\\', 'Backslash')
  await settleFully(panel)
  expect(views.panes()).toHaveLength(2)
  expect(views.headers()).toHaveLength(0)
  expect(sameElements(views.canvases(), surfaces)).toBe(true)

  views.keys.pressMod('\\', 'Backslash')
  await settleFully(panel)
  expect(views.headers()).toHaveLength(2)
  expect(sameElements(views.canvases(), surfaces)).toBe(true)
})
