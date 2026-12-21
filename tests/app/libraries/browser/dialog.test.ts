import { afterAll, afterEach, beforeAll, expect, mock, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'
import { ref } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import { closeLibraryBrowser } from '@/app/libraries'
import { createSharedEditorMenuActions } from '@/app/shell/menu/actions/editor'

import { fillAndEnter, textbox } from '#tests/helpers/components/authoring'
import { chooseOption, settleFully } from '#tests/helpers/components/interact'
import {
  allByTestId,
  byTestId,
  libraryRow,
  installLibraryDom,
  mountLibraryChrome,
  openManager,
  publishLibrary,
  until
} from '#tests/helpers/components/libraries'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { comboboxNamed } from '#tests/helpers/components/query'
import { createButtonSet, createSlottedCard } from '#tests/helpers/libraries/browser/scene'
import { mockLibraryDisk } from '#tests/helpers/libraries/disk'
import {
  enabledLibraryStates,
  fillFirstSlot,
  selectedInstance,
  slotComponentNames
} from '#tests/helpers/libraries/store'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  vi.restoreAllMocks()
  closeLibraryBrowser()
  mounted?.unmount()
  mounted?.store.dispose()
  mounted = undefined
})

async function mountDocument() {
  const panel = await mountLibraryChrome(createEditorStore())
  mounted = panel
  return panel
}

const browserDialog = () => byTestId('library-browser')

/** The dialog is open: its content is in the page. */
const isOpen = () => document.querySelector('[data-test-id="library-browser"]') !== null

async function insertFromBrowser(panel: MountedComponent) {
  byTestId('library-browser-insert').click()
  await settleFully(panel)
}

test('explore component starts from the instance and inserts what was tried', async () => {
  const panel = await mountDocument()
  const { store } = panel
  const ids = createButtonSet(store.graph, store.state.currentPageId)
  const placed = expectDefined(
    store.createInstanceFromComponent(ids.secondaryId, 0, 200),
    'instance'
  )
  store.select([placed])
  await settleFully(panel)

  byTestId('component-properties-explore').click()
  await settleFully(panel)
  const dialog = browserDialog()
  expect(byTestId('library-browser-name', dialog).textContent).toBe('Button')
  expect(comboboxNamed(dialog, 'Type').textContent).toContain('Secondary')

  const label = textbox(byTestId('library-browser-properties', dialog), 'Label')
  await fillAndEnter(panel, label, 'Shuffle')
  await insertFromBrowser(panel)
  expect(isOpen()).toBe(false)

  const inserted = selectedInstance(store)
  expect(inserted?.type).toBe('INSTANCE')
  expect(inserted?.componentId).toBe(ids.secondaryId)
  expect(inserted?.texts).toEqual(['Shuffle'])

  // One undo takes the whole insert back: the instance itself, not only its text.
  expect(inserted?.id).toBeTruthy()
  store.undo.undo()
  expect(store.graph.getNode(inserted?.id ?? '')).toBeUndefined()

  // The View menu opens it too, on this file's components.
  const menu: Partial<Record<string, () => void>> = createSharedEditorMenuActions(
    mock(),
    ref(false)
  )
  menu.components?.()
  await settleFully(panel)
  expect(isOpen()).toBe(true)
  expect(allByTestId('library-browser-component', browserDialog())).toHaveLength(1)
  // Opened on no particular component, it shows the first one.
  expect(byTestId('library-browser-name', browserDialog()).textContent).toBe('Button')
})

test('explore brings the slot content of an instance along and inserts it', async () => {
  const panel = await mountDocument()
  const { store } = panel
  const ids = createSlottedCard(store.graph, store.state.currentPageId)
  fillFirstSlot(store, ids.instanceId, ids.starId)
  await settleFully(panel)

  byTestId('component-properties-explore').click()
  await settleFully(panel)
  const dialog = browserDialog()
  expect(byTestId('library-browser-name', dialog).textContent).toBe('Card')
  expect(byTestId('library-browser-properties', dialog).textContent).toContain('Body')
  await insertFromBrowser(panel)
  expect(isOpen()).toBe(false)

  const inserted = selectedInstance(store)
  // A new instance, not the explored one, which was selected before.
  expect(inserted?.id).toBeTruthy()
  expect(inserted?.id).not.toBe(ids.instanceId)
  expect(inserted?.componentId).toBe(ids.cardId)
  expect(slotComponentNames(store, inserted?.id ?? '')).toEqual(['Star'])
})

test('insert keeps slot content out of the container it would nest in', async () => {
  const panel = await mountDocument()
  const { store } = panel
  const ids = createSlottedCard(store.graph, store.state.currentPageId)
  fillFirstSlot(store, ids.instanceId, ids.starId)
  // Inside Star, a Card holding a Star would make Star contain itself.
  store.state.enteredContainerId = ids.starId
  await settleFully(panel)

  byTestId('component-properties-explore').click()
  await settleFully(panel)
  expect(byTestId('library-browser-name', browserDialog()).textContent).toBe('Card')
  await insertFromBrowser(panel)
  expect(isOpen()).toBe(false)

  const inserted = selectedInstance(store)
  // A new instance, not the explored one, which already sits outside Star.
  expect(inserted?.id).toBeTruthy()
  expect(inserted?.id).not.toBe(ids.instanceId)
  expect(inserted?.componentId).toBe(ids.cardId)
  expect(inserted?.parentId).not.toBe(ids.starId)
  expect(slotComponentNames(store, inserted?.id ?? '')).toEqual(['Star'])
})

test('browse library tries a component of a library this file does not use yet', async () => {
  const disk = mockLibraryDisk()
  const library = createEditorStore()
  createButtonSet(library.graph, library.state.currentPageId)
  // The library lives in its file, which the next tab finds it by.
  await disk.saveAs(library, '/disk/browser-e2e.fig')
  const first = await mountLibraryChrome(library)
  await publishLibrary(first, 'browser-e2e', 'Browser E2E')
  first.unmount()
  library.dispose()

  const panel = await mountLibraryChrome(createEditorStore())
  mounted = panel
  const manager = await openManager(panel)
  byTestId('library-browse', libraryRow(manager, 'Browser E2E')).click()
  await until(
    panel,
    () => document.querySelector('[data-test-id="library-browser"]') !== null,
    'the browser'
  )
  await until(
    panel,
    () => document.querySelector('[data-test-id="library-browser-name"]')?.textContent === 'Button',
    'the library to load'
  )

  const dialog = browserDialog()
  const source = allByTestId('library-browser-source', dialog).find((element) =>
    element.textContent?.includes('Browser E2E')
  )
  expect(source?.getAttribute('aria-current')).toBe('true')
  await chooseOption(panel, comboboxNamed(dialog, 'Type'), 'Secondary')
  await insertFromBrowser(panel)
  await until(panel, () => !isOpen(), 'the browser to close')

  const inserted = selectedInstance(panel.store)
  expect(inserted?.type).toBe('INSTANCE')
  expect(inserted?.componentName).toBe('Type=Secondary')
  expect(enabledLibraryStates(panel.store)).toEqual([true])
})
