import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { watch } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import { leaveTab } from '@/app/shell/tab-leave'
import {
  activeTab,
  closeTab,
  createTab,
  getTabsSnapshot,
  switchAdjacentTab,
  switchTab
} from '@/app/tabs'
import CommentsLayer from '@/components/comments/CommentsLayer.vue'
import DesignPanel from '@/components/DesignPanel.vue'
import TabBar from '@/components/tabs/TabBar.vue'

import { pressMouse, settleFully, typeIntoInput } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { propertyField, spinbutton } from '#tests/helpers/components/query'

/** Work in a tab that another tab replaces on screen is still there when the tab comes back. */

let stopLeaving: () => void
beforeAll(() => {
  installDom()
  // What the editor's layout does whenever another tab comes to the front, however it does.
  stopLeaving = watch(() => activeTab.value?.id, leaveTab, { flush: 'sync' })
})
afterAll(async () => {
  stopLeaving()
  await uninstallDom()
})

let mounted: MountedComponent[] = []
/** Closes every tab that can close: the list the app is left with has only Home, or nothing. */
async function closeOpenTabs() {
  for (const tab of getTabsSnapshot()) await closeTab(tab.id, 'discard')
}
beforeEach(async () => {
  mounted = []
  // Files that ran before leave their tabs behind; the cycle below is over these tabs alone.
  await closeOpenTabs()
})
afterEach(async () => {
  for (const component of mounted) component.unmount()
  await closeOpenTabs()
})

/** Two document tabs, the first in front, each with the comment layer its editor keeps. */
async function twoTabs() {
  const stores = [createEditorStore(), createEditorStore()] as const
  // New documents open on pages of the same ID, which the comments must not confuse.
  stores[1].state.currentPageId = stores[0].state.currentPageId
  const tabs = stores.map((store) => createTab(store))
  switchTab(expectDefined(tabs[0]).id)
  const bar = await mountInStore(TabBar, {}, stores[0])
  mounted.push(bar)
  const canvases = stores.map(() => {
    const canvas = document.createElement('canvas')
    document.body.append(canvas)
    return canvas
  })
  for (const [index, store] of stores.entries()) {
    mounted.push(await mountInStore(CommentsLayer, { canvasEl: canvases[index] }, store))
  }
  const tabElements = () =>
    [...bar.root.querySelectorAll<HTMLElement>('[data-test-id="tabbar-tab"]')].filter(
      (_, position) => position >= getTabsSnapshot().indexOf(expectDefined(tabs[0]))
    )
  const selected = (index: number) => tabElements()[index]?.getAttribute('aria-selected')
  const composers = () => [
    ...document.querySelectorAll<HTMLTextAreaElement>('textarea[aria-label="Add a comment"]')
  ]
  return { stores, tabs, bar, canvases, tabElements, selected, composers }
}

/** Writes a comment on the first tab's page: the Comment tool, a click, and some text. */
async function writeComment(setup: Awaited<ReturnType<typeof twoTabs>>, text: string) {
  const [store] = setup.stores
  store.setTool('COMMENT')
  const canvas = expectDefined(setup.canvases[0])
  canvas.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 300,
      clientY: 200
    })
  )
  await settleFully(expectDefined(setup.bar))
  const composer = expectDefined(setup.composers()[0], 'comment composer')
  expect(document.activeElement).toBe(composer)
  composer.value = text
  composer.dispatchEvent(new Event('input', { bubbles: true }))
  await settleFully(setup.bar)
  // Only the editor of the document in front shows the card, though both keep a layer.
  expect(setup.composers()).toHaveLength(1)
}

test('a comment being written keeps its pin and text', async () => {
  const setup = await twoTabs()
  await writeComment(setup, 'Check this spacing')

  switchAdjacentTab(1)
  await settleFully(setup.bar)
  expect(setup.selected(1)).toBe('true')
  // Another tab, Home, may sit between the second tab and the first: the shortcut wraps round.
  for (let step = 0; step < getTabsSnapshot().length && setup.selected(0) !== 'true'; step++) {
    switchAdjacentTab(1)
    await settleFully(setup.bar)
  }
  expect(setup.selected(0)).toBe('true')
  expect(setup.composers().map((composer) => composer.value)).toEqual(['Check this spacing'])
})

test('a click on another tab keeps the comment being written, as a shortcut does', async () => {
  const setup = await twoTabs()
  await writeComment(setup, 'Check this spacing')

  pressMouse(expectDefined(setup.tabElements()[1]))
  await settleFully(setup.bar)
  expect(setup.selected(1)).toBe('true')
  // The other document shows no card, nor this one's draft.
  expect(setup.composers()).toHaveLength(0)
  pressMouse(expectDefined(setup.tabElements()[0]))
  await settleFully(setup.bar)
  expect(setup.composers().map((composer) => composer.value)).toEqual(['Check this spacing'])
})

test('a number typed and not yet committed reaches its document when a shortcut switches tabs', async () => {
  const setup = await twoTabs()
  const [store] = setup.stores
  const panel = await mountInStore(DesignPanel, {}, store)
  mounted.push(panel)
  const id = store.createShape('RECTANGLE', 100, 100, 200, 150)
  store.select([id])
  // As in a document just opened: the number typed below is the only edit to undo.
  store.undo.clear()
  await panel.settle()

  const width = () => spinbutton(panel.root, 'Width')
  width().focus()
  await panel.settle()
  const input = expectDefined(propertyField(panel.root, 'width').querySelector('input'), 'input')
  input.focus()
  typeIntoInput(input, '240')
  expect(document.activeElement).toBe(input)
  // Typing previews the number on the layer; only a commit makes it an edit that undo takes back.
  expect(store.undo.canUndo).toBe(false)
  // The shortcut switches tabs without the click that would blur the field first.
  switchAdjacentTab(1)
  await settleFully(panel)
  expect(setup.selected(1)).toBe('true')
  expect(store.undo.canUndo).toBe(true)
  switchTab(expectDefined(setup.tabs[0]).id)
  await settleFully(panel)
  expect(store.graph.getNode(id)?.width).toBe(240)
})
