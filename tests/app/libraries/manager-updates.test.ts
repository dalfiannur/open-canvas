import { afterAll, afterEach, beforeAll, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { closeLibraryReview, useLibraryService } from '@/app/libraries'
import { libraryManagerOpen } from '@/app/libraries/manager'
import { publishLibraryDialogOpen } from '@/app/libraries/publish/dialog'

import {
  buttonMatching,
  checkbox,
  fillInput,
  isChecked,
  popupEntryMatching,
  pressEscape
} from '#tests/helpers/components/authoring'
import { openPopup, pressMouse, settleFully } from '#tests/helpers/components/interact'
import {
  byTestId,
  dialogTitled,
  enableLibrary,
  insertAsset,
  installLibraryDom,
  labelledField,
  mountLibraryChrome,
  openManager,
  openPublishDialog,
  showAssetList,
  until
} from '#tests/helpers/components/libraries'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import { mockLibraryDisk, type LibraryDisk } from '#tests/helpers/libraries/disk'
import { attachCanvas } from '#tests/helpers/libraries/pixels'
import { clearToasts } from '#tests/helpers/toasts'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

const mounts = new Set<MountedComponent>()
afterEach(() => {
  closeLibraryReview()
  for (const mount of mounts) close(mount)
  libraryManagerOpen.value = false
  publishLibraryDialogOpen.value = false
  vi.restoreAllMocks()
  clearToasts()
})

async function mount(store: EditorStore) {
  const panel = await mountLibraryChrome(store)
  mounts.add(panel)
  return panel
}

/** Leaves the document's tab, as switching to another does; its store goes on. */
function close(panel: MountedComponent) {
  if (!mounts.delete(panel)) return
  panel.unmount()
}

const yellow = {
  type: 'SOLID' as const,
  color: { r: 1, g: 0.8, b: 0.1, a: 1 },
  opacity: 1,
  visible: true,
  blendMode: 'NORMAL' as const
}

/** A library document with a Button and a Card, saved as a file, and its one tab left open. */
async function libraryDocument(disk: LibraryDisk) {
  const library = createEditorStore()
  const { graph } = library
  const pageId = library.state.currentPageId
  const buttonId = graph.createNode('COMPONENT', pageId, {
    name: 'Button',
    componentKey: 'button',
    width: 80,
    height: 32,
    cornerRadius: 4,
    fills: [yellow]
  }).id
  graph.createNode('TEXT', buttonId, {
    name: 'Label',
    text: 'Old',
    x: 16,
    y: 6,
    width: 48,
    height: 20
  })
  const cardId = graph.createNode('COMPONENT', pageId, {
    name: 'Card',
    componentKey: 'card',
    x: 180,
    width: 160,
    height: 100
  }).id
  // The library lives in its file, which other tabs find it by.
  await disk.saveAs(library, '/disk/manager-e2e.fig')
  return { library, buttonId, cardId }
}

/** The library's first publication, of everything its document holds, from its dialog. */
async function publishFirst(library: EditorStore) {
  const panel = await mount(library)
  const publish = await openPublishDialog(panel)
  await fillInput(panel, labelledField(publish, 'Library ID'), 'manager-e2e')
  await fillInput(panel, labelledField(publish, 'Library name'), 'Manager E2E')
  expect(publish.textContent).toContain('Changes')
  expect(isChecked(checkbox(publish, 'Button'))).toBe(true)
  expect(isChecked(checkbox(publish, 'Card'))).toBe(true)
  button(publish, 'Publish library').click()
  await until(panel, () => dialogTitled('Publish library') === undefined, 'the publish to end')
  close(panel)
}

/** A new document that uses the library, with an instance of each component on two pages. */
async function consumerDocument() {
  const consumer = createEditorStore()
  const panel = await mount(consumer)
  await enableLibrary(panel, 'Manager E2E')
  await pressEscape(panel)
  await showAssetList(panel)
  await insertAsset(panel, 'Button')
  await insertAsset(panel, 'Card')
  const second = consumer.graph.addPage('Second')
  for (const instance of [...consumer.graph.getAllNodes()].filter(
    (node) => node.type === 'INSTANCE'
  )) {
    if (!instance.componentId) throw new Error('Inserted instance missing')
    consumer.graph.createNode('INSTANCE', second.id, { componentId: instance.componentId })
  }
  close(panel)
  return consumer
}

/** The library's components, changed after they were published. */
function editLibrary(library: EditorStore, buttonId: string, cardId: string) {
  library.graph.updateNode(buttonId, {
    width: 144,
    height: 48,
    name: 'Button updated',
    cornerRadius: 14,
    fills: [{ ...yellow, color: { r: 1, g: 0.25, b: 0.1, a: 1 } }]
  })
  const label = library.graph.getChildren(buttonId).find((node) => node.type === 'TEXT')
  if (label) library.graph.updateNode(label.id, { text: 'New', x: 48, y: 14 })
  library.graph.updateNode(cardId, { name: 'Card updated', width: 240, height: 140 })
  library.requestRender()
}

/** What a library file publishes the Button alone as, which the consumer then has an update for. */
async function publishButtonUpdate(library: EditorStore) {
  await useLibraryService().publishSelected(library, {
    libraryId: 'manager-e2e',
    name: 'Manager E2E',
    description: 'Wider button',
    selectedAssetKeys: new Set(['button'])
  })
}

const publishButton = (publish: HTMLElement) => button(publish, 'Publish library')
const changeBox = (publish: HTMLElement, name: string) =>
  publish.querySelector<HTMLElement>(`[role=checkbox][aria-label=${JSON.stringify(name)}]`)

test('library manager publishes only the changes selected and offers the rest again', async () => {
  const disk = mockLibraryDisk()
  const { library, buttonId, cardId } = await libraryDocument(disk)
  await publishFirst(library)
  editLibrary(library, buttonId, cardId)

  const panel = await mount(library)
  const publish = await openPublishDialog(panel)
  await fillInput(panel, labelledField(publish, 'Revision description'), 'Wider button')
  expect(labelledField(publish, 'Library ID').disabled).toBe(true)
  expect(isChecked(expectDefined(changeBox(publish, 'Button updated'), 'Button change'))).toBe(true)
  expect(isChecked(expectDefined(changeBox(publish, 'Card updated'), 'Card change'))).toBe(true)
  const search = expectDefined(
    publish.querySelector<HTMLInputElement>('input[placeholder="Search changes"]'),
    'change search'
  )
  await fillInput(panel, search, 'Button')
  expect(changeBox(publish, 'Card updated')).toBeNull()
  pressMouse(checkbox(publish, 'Changes'))
  await panel.settle()
  await fillInput(panel, search, '')
  expect(isChecked(expectDefined(changeBox(publish, 'Button updated'), 'Button change'))).toBe(
    false
  )
  expect(isChecked(expectDefined(changeBox(publish, 'Card updated'), 'Card change'))).toBe(true)
  pressMouse(expectDefined(changeBox(publish, 'Card updated'), 'Card change'))
  await panel.settle()
  expect(publishButton(publish).disabled).toBe(true)
  pressMouse(expectDefined(changeBox(publish, 'Button updated'), 'Button change'))
  await panel.settle()
  publishButton(publish).click()
  await until(panel, () => dialogTitled('Publish library') === undefined, 'the publish to end')

  const again = await openPublishDialog(panel)
  expect(isChecked(expectDefined(changeBox(again, 'Card updated'), 'Card change'))).toBe(true)
  expect(changeBox(again, 'Button updated')).toBeNull()
  await pressEscape(panel)
  await pressEscape(panel)
  await until(
    panel,
    () => document.querySelector('[data-test-id="asset-libraries-dialog"]') === null,
    'the manager to close'
  )
})

/** A consumer of the library, whose Button the library has since updated, in front. */
async function consumerWithUpdate(disk: LibraryDisk, { canvas = false } = {}) {
  const { library, buttonId, cardId } = await libraryDocument(disk)
  await publishFirst(library)
  const consumer = await consumerDocument()
  if (canvas) await attachCanvas(consumer)
  editLibrary(library, buttonId, cardId)
  await publishButtonUpdate(library)
  const panel = await mount(consumer)
  return { consumer, panel }
}

const nodeIds = (store: EditorStore) => [...store.graph.getAllNodes()].map((node) => node.id)
const updatesTab = (manager: HTMLElement) =>
  expectDefined(
    [...manager.querySelectorAll<HTMLElement>('[role=tab]')].find((tab) =>
      /Updates/.test(tab.textContent ?? '')
    ),
    'Updates tab'
  )
const instanceCount = () => byTestId('library-update-instance-count').textContent?.trim()

test('library manager scopes populated updates and does not mutate on discovery', async () => {
  const { consumer, panel } = await consumerWithUpdate(mockLibraryDisk())

  await until(
    panel,
    () => document.querySelector('button[aria-label="Review library updates"]') !== null,
    'the update to be found'
  )
  button(panel.root, 'Review library updates').click()
  const manager = await until(
    panel,
    () => document.querySelector('[data-test-id="asset-libraries-dialog"]') !== null,
    'Manage libraries'
  ).then(() => byTestId('asset-libraries-dialog'))
  expect(updatesTab(manager).getAttribute('data-state')).toBe('active')
  await until(
    panel,
    () => manager.textContent?.includes('Button updated') === true,
    'the update row'
  )
  const before = nodeIds(consumer)
  expect(instanceCount()).toBe('Instances: 1')
  expect(nodeIds(consumer)).toEqual(before)

  const all = expectDefined(
    manager.querySelector<HTMLElement>('[role=switch][aria-label="Show updates for all pages"]'),
    'all pages switch'
  )
  all.click()
  await until(panel, () => instanceCount() === 'Instances: 2', 'the count over all pages')
  await pressEscape(panel)
})

const componentsOf = (store: EditorStore, ids: string[]) =>
  ids.map((id) => store.graph.getNode(id)?.componentId)

test('updates one instance, reviews it, and undoes and redoes the update', async () => {
  const { consumer, panel } = await consumerWithUpdate(mockLibraryDisk(), { canvas: true })
  await until(
    panel,
    () => document.querySelector('button[aria-label="Review library updates"]') !== null,
    'the update to be found'
  )
  // Instances of the Button, whose component the library updated, on either page.
  const instances = [...consumer.graph.getAllNodes()]
    .filter(
      (node) =>
        node.type === 'INSTANCE' &&
        node.componentId &&
        consumer.graph.getNode(node.componentId)?.name.includes('Button')
    )
    .map((node) => node.id)
  expect(instances).toHaveLength(2)
  consumer.select([expectDefined(instances[0], 'first instance')])
  await settleFully(panel)

  const instanceUpdate = () =>
    document.querySelector<HTMLElement>('[data-test-id="instance-update-action"]')
  await openPopup(panel, expectDefined(instanceUpdate(), 'update action'))
  const updateItem = () => document.querySelector('[data-test-id="instance-update-selected"]')
  expect(updateItem()).not.toBeNull()
  await pressEscape(panel)
  await until(panel, () => updateItem() === null, 'the menu to close')
  const origin = {
    pageId: consumer.state.currentPageId,
    selectedIds: [...consumer.state.selectedIds],
    panX: consumer.state.panX,
    panY: consumer.state.panY,
    zoom: consumer.state.zoom
  }
  await openPopup(panel, expectDefined(instanceUpdate(), 'update action'))
  byTestId('instance-review-update').click()
  await until(
    panel,
    () => document.querySelector('[data-test-id="library-update-review"]') !== null,
    'the review'
  )
  const review = byTestId('library-update-review')
  await until(panel, () => review.querySelector('img[alt="Updated"]') !== null, 'the previews')
  const headings = [...review.querySelectorAll('h3')].map((heading) => heading.textContent?.trim())
  expect(headings).toEqual(expect.arrayContaining(['Current', 'Updated']))
  expect(review.querySelector('img[alt="Current"]')).not.toBeNull()
  expect(button(review, 'Previous instance').disabled).toBe(true)
  expect(button(review, 'Next instance').disabled).toBe(true)
  const otherPage = consumer.graph
    .getPages()
    .find((page) => page.id !== consumer.state.currentPageId)
  if (otherPage) await consumer.switchPage(otherPage.id)
  consumer.clearSelection()
  consumer.state.panX += 120
  consumer.state.panY -= 80
  consumer.state.zoom = 0.5
  await pressEscape(panel)
  await until(
    panel,
    () => document.querySelector('[data-test-id="library-update-review"]') === null,
    'the review to close'
  )
  await until(
    panel,
    () => consumer.state.currentPageId === origin.pageId && consumer.state.zoom === origin.zoom,
    'the view to be restored'
  )
  expect({
    pageId: consumer.state.currentPageId,
    selectedIds: [...consumer.state.selectedIds],
    panX: consumer.state.panX,
    panY: consumer.state.panY,
    zoom: consumer.state.zoom
  }).toEqual(origin)

  await openPopup(panel, expectDefined(instanceUpdate(), 'update action'))
  popupEntryMatching('menuitem', /Update selected instance/).click()
  await until(panel, () => instanceUpdate() === null, 'the instance to be updated')
  expect(new Set(componentsOf(consumer, instances)).size).toBe(2)

  consumer.select([expectDefined(instances[1], 'second instance')])
  await until(panel, () => instanceUpdate() !== null, 'the update action for the other instance')

  consumer.undo.undo()
  expect(new Set(componentsOf(consumer, instances)).size).toBe(1)
  consumer.undo.redo()
  expect(new Set(componentsOf(consumer, instances)).size).toBe(2)

  const manager = await openManager(panel)
  pressMouse(updatesTab(manager))
  // The Button left to update is on the other page, which the list shows once asked for all pages.
  await until(panel, () => manager.querySelector('[role=switch]') !== null, 'the page scope')
  expectDefined(
    manager.querySelector<HTMLElement>('[role=switch][aria-label="Show updates for all pages"]'),
    'all pages switch'
  ).click()
  await until(
    panel,
    () => manager.textContent?.includes('Button updated') === true,
    'the update row'
  )
  buttonMatching(manager, /Button updated/).click()
  await until(
    panel,
    () => document.querySelector('[data-test-id="library-update-review"]') !== null,
    'the review'
  )
  await pressEscape(panel)
  await until(
    panel,
    () => document.querySelector('[data-test-id="library-update-review"]') === null,
    'the review to close'
  )
  expect(manager.textContent).not.toContain('Card updated')
})
