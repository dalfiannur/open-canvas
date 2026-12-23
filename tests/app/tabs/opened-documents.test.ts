import { afterEach, beforeEach, expect, test, vi } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { closePrompt } from '@/app/document/close/prompt'
import { allTabs, closeTab, getActiveStore, getTabsSnapshot, openFileInNewTab } from '@/app/tabs'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'
import { removeAllTabs } from '#tests/helpers/components/app/shell'

useAutomationHandlerGlobals()
// The handlers' globals skip layout, which is what these documents are opened to have computed.
beforeEach(() => {
  vi.restoreAllMocks()
})
afterEach(removeAllTabs)

/**
 * A `.fig` file whose auto-layout row the app recomputes the first time its page is shown: the
 * two rectangles are saved stacked at the origin, as a hand-edited file may be.
 */
async function savedRow(pageNames: string[]) {
  await initCodec()
  const source = new SceneGraph()
  const pages = pageNames.map((name) => source.addPage(name))
  // A new document's own page holds the row unless pages are named.
  const shown = expectDefined(pages.at(-1) ?? source.getPages()[0], 'page')
  const row = source.createNode('FRAME', shown.id, {
    name: 'Row',
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    itemSpacing: 8,
    width: 10,
    height: 10
  })
  source.createNode('RECTANGLE', row.id, { width: 40, height: 20 })
  source.createNode('RECTANGLE', row.id, { width: 40, height: 20 })
  return exportFigFile(source)
}

async function openSaved(pageNames: string[], name: string) {
  const bytes = await savedRow(pageNames)
  const store = await settle(openFileInNewTab(new File([bytes.slice()], `${name}.fig`)))
  const tab = expectDefined(
    getTabsSnapshot().find((entry) => entry.store === store),
    'tab'
  )
  await settle(Promise.resolve())
  expect(store.state.preparation).toBeNull()
  return tab
}

const isDirty = (id: string) => allTabs.value.find((tab) => tab.id === id)?.isDirty

const rowOf = (store: ReturnType<typeof getActiveStore>) =>
  expectDefined(
    store.graph.getChildren(store.state.currentPageId).find((node) => node.name === 'Row'),
    'Row'
  )

/** The tab closes without asking, as it would not with unsaved work. */
async function closesWithoutAsking(id: string) {
  await closeTab(id)
  expect(closePrompt.value).toBeNull()
  expect(getTabsSnapshot().some((tab) => tab.id === id)).toBe(false)
}

// Opening a page lays it out, which updates node sizes and positions but is not an edit.
test('an opened .fig file stays saved until it is edited', async () => {
  const tab = await openSaved([], 'laid-out')
  // The row hugs its two rectangles and their gap, a size the file did not hold.
  expect(rowOf(tab.store).width).toBe(88)
  expect(isDirty(tab.id)).toBe(false)
  expect(tab.store.hasUnsavedChanges()).toBe(false)

  await closesWithoutAsking(tab.id)
})

// A page's layers load from the opened file the first time it is shown.
test('showing another page of an opened .fig file keeps it saved', async () => {
  const tab = await openSaved(['First', 'Second'], 'two-pages')
  const { store } = tab
  const second = expectDefined(
    store.graph.getPages().find((page) => page.name === 'Second'),
    'Second page'
  )
  expect(store.graph.getChildren(second.id)).toHaveLength(0)

  await settle(store.switchPage(second.id))
  expect(store.state.preparation).toBeNull()
  expect(getActiveStore()).toBe(store)
  expect(store.graph.getChildren(store.state.currentPageId).length).toBeGreaterThan(0)
  expect(rowOf(store).width).toBe(88)
  expect(isDirty(tab.id)).toBe(false)
  expect(store.hasUnsavedChanges()).toBe(false)

  await closesWithoutAsking(tab.id)
})
