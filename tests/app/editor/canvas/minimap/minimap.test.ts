import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h, type ShallowRef } from 'vue'

import { resolveEditorProfile } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { useEditorStore } from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session/create'
import { appPreferences } from '@/app/settings/preferences/store'
import { closeTab } from '@/app/tabs'
import { useMinimapPage } from '@/components/canvas/minimap/useMinimapPage'
import type { MinimapTile } from '@/components/canvas/minimap/useMinimapThumbnails'

import {
  createOverflowingFrame,
  createScreenRow,
  createUndrawnLayer,
  SCREEN
} from '#tests/helpers/canvas/minimap/scene'
import { settleFully, wait } from '#tests/helpers/components/interact'
import {
  attachTiledCanvas,
  drawTiles,
  mountMinimap,
  type MountedMinimap
} from '#tests/helpers/components/minimap'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import type { MountedComponent } from '#tests/helpers/components/mount'
import { settleUntil } from '#tests/helpers/components/settings-dialog'
import {
  closeMenus,
  menuEntries,
  menuEntry,
  mountMenuBar,
  mountZoomMenu,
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
  appPreferences.value.navigation.showMinimap = true
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
})

/** The page at 100%, its origin 50 px into the canvas, drawn into tiles as the canvas draws it. */
async function pageShown(build: (store: ReturnType<typeof createEditorStore>) => void) {
  const store = createEditorStore()
  build(store)
  const renderer = await attachTiledCanvas(store)
  Object.assign(store.state, { zoom: 1, panX: 50, panY: 50 })
  drawTiles(store, renderer)
  return { store, renderer }
}

async function minimapOn(store: Parameters<typeof mountMinimap>[0]): Promise<MountedMinimap> {
  const minimap = await mountMinimap(store)
  mounted.push(minimap.panel)
  await settleUntil(minimap.panel, () => minimap.element() !== null)
  return minimap
}

test('the minimap shows the page and moves the canvas from it', async () => {
  const { store } = await pageShown((s) => createScreenRow(s.graph, s.state.currentPageId))
  const minimap = await minimapOn(store)
  expect(minimap.element()).not.toBeNull()

  // Pressing the last screen on the map centres the canvas on it.
  const box = minimap.box()
  minimap.press(box.width - 12, box.height / 2)
  minimap.release()
  const lastScreen = (SCREEN.count - 1) * (SCREEN.width + SCREEN.gap)
  expect(minimap.viewCenter().x).toBeGreaterThan(lastScreen)
  await settleFully(minimap.panel)

  // Dragging the viewport rectangle moves the canvas with it.
  const before = minimap.viewCenter()
  const rectangle = minimap.viewportBox()
  const start = { x: rectangle.x + rectangle.width / 2 + 3, y: rectangle.y + rectangle.height / 2 }
  minimap.press(start.x, start.y)
  // The rectangle is held where it was pressed, not by its centre: the view stays put.
  minimap.move(start.x, start.y)
  expect(minimap.viewCenter().x).toBeCloseTo(before.x, 0)
  for (let step = 1; step <= 4; step++) minimap.move(start.x - 10 * step, start.y)
  minimap.release()
  const after = minimap.viewCenter()
  expect(after.x).toBeLessThan(before.x - SCREEN.width)
  expect(after.y).toBeCloseTo(before.y, 0)
})

test('the minimap shows a small frame whose layer reaches far out of it', async () => {
  const { store } = await pageShown((s) => createOverflowingFrame(s.graph, s.state.currentPageId))
  const minimap = await minimapOn(store)
  expect(minimap.element()).not.toBeNull()
})

test('the minimap shows the view on a page whose layers draw nothing', async () => {
  const { store } = await pageShown((s) => createUndrawnLayer(s.graph, s.state.currentPageId))
  const minimap = await minimapOn(store)
  expect(minimap.viewportElement()).not.toBeNull()
})

/** Whether the picture has a pixel that is mostly `channel` of red or blue. */
function paints(picture: MinimapTile | null, channel: 'red' | 'blue'): boolean {
  const data = expectDefined(picture, 'page picture').thumbnail.pixels.data
  for (let at = 0; at < data.length; at += 4) {
    const [r = 0, , b = 0] = [data[at], data[at + 1], data[at + 2]]
    if (channel === 'blue' ? b > r + 60 : r > b + 60) return true
  }
  return false
}

test('the minimap drops the picture of a document another one replaces', async () => {
  const { store, renderer } = await pageShown((s) =>
    createScreenRow(s.graph, s.state.currentPageId)
  )
  let picture: ShallowRef<MinimapTile | null> | undefined
  const Probe = defineComponent({
    setup() {
      const active = useEditorStore()
      picture = useMinimapPage(
        active,
        () => active.state,
        () => ({ width: 200, height: 100 })
      ).picture
      return () => h('div')
    }
  })
  const probe = await mountInStore(Probe, {}, store)
  mounted.push(probe)
  const page = () => expectDefined(picture, 'page picture')
  await settleUntil(probe, () => page().value !== null)
  expect(paints(page().value, 'blue')).toBe(true)

  // Another document takes the row's place, its page under the same ID and with one red screen.
  const pageId = store.state.currentPageId
  const ids = [store.graph.rootId, pageId]
  const graph = new SceneGraph(() => ids.shift() ?? crypto.randomUUID())
  graph.createNode('RECTANGLE', pageId, {
    width: 390,
    height: 800,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
  })
  store.replaceGraph(graph)
  // The map holds no picture of the row once the other document is on screen, before it is drawn.
  expect(page().value).toBeNull()

  drawTiles(store, renderer)
  await settleUntil(probe, () => page().value !== null)
  expect(paints(page().value, 'red')).toBe(true)
  expect(paints(page().value, 'blue')).toBe(false)
})

test('the minimap hides from its own menu and comes back from View', async () => {
  const { store } = await pageShown((s) => createScreenRow(s.graph, s.state.currentPageId))
  tabId = openDocumentTab(store)
  const minimap = await minimapOn(store)

  await minimap.openMenu()
  const hide = menuEntry('menuitem', 'Hide minimap')
  // The canvas's own menu stays closed: the minimap answers its right-click.
  expect(minimap.canvasContextMenus()).toBe(0)
  hide.click()
  await settleFully(minimap.panel)
  expect(appPreferences.value.navigation.showMinimap).toBe(false)

  const bar = await mountMenuBar(store)
  mounted.push(bar)
  await openMenuBarMenu(bar, 'View')
  const toggle = menuEntry('menuitemcheckbox', 'Minimap')
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  toggle.click()
  await settleFully(bar)
  expect(appPreferences.value.navigation.showMinimap).toBe(true)
  await closeMenus(bar)
})

test('a deck has no minimap: it moves slide by slide from its filmstrip', async () => {
  const { store } = await pageShown((s) => createScreenRow(s.graph, s.state.currentPageId))
  tabId = openDocumentTab(store)
  const minimap = await minimapOn(store)
  expect(minimap.element()).not.toBeNull()

  store.setDocumentKind('slides')
  await settleFully(minimap.panel)
  // The editor's canvas shows a minimap only while its profile offers one.
  expect(resolveEditorProfile(store.state).minimap).toBe(false)

  // Nor does it offer one to turn on, in the View menu or the zoom menu.
  const bar = await mountMenuBar(store)
  mounted.push(bar)
  await openMenuBarMenu(bar, 'View')
  expect(menuEntries('menuitemcheckbox', 'Rulers')).toHaveLength(1)
  expect(menuEntries('menuitemcheckbox', 'Minimap')).toHaveLength(0)
  await closeMenus(bar)
  const zoom = await mountZoomMenu(store)
  mounted.push(zoom)
  await openZoomMenu(zoom)
  expect(menuEntries('menuitem', /^Zoom to fit/)).toHaveLength(1)
  expect(document.querySelector('[data-test-id=zoom-menu-minimap]')).toBeNull()
  await closeMenus(zoom)
})
