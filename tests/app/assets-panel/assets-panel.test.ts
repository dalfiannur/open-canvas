import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { chooseOption, pressMouse, settleFully } from '#tests/helpers/components/interact'
import {
  allByTestId,
  byTestId,
  installLibraryDom,
  mountLibraryChrome,
  until
} from '#tests/helpers/components/libraries'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button, comboboxNamed, section } from '#tests/helpers/components/query'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted?.store.dispose()
  mounted = undefined
})

async function mountDocument(store: EditorStore = createEditorStore()) {
  mounted = await mountLibraryChrome(store)
  return mounted
}

/** The selected layer as an instance: what it is, where it sits, and the texts it shows. */
function selectedNode(store: EditorStore) {
  const selectedId = [...store.state.selectedIds][0]
  const selected = selectedId ? store.graph.getNode(selectedId) : null
  return selected
    ? {
        id: selected.id,
        type: selected.type,
        parentId: selected.parentId,
        componentId: selected.componentId,
        pageId: store.state.currentPageId,
        width: selected.width,
        childTexts: store.graph
          .getChildren(selected.id)
          .filter((child) => child.type === 'TEXT')
          .map((child) => child.text)
      }
    : null
}

/** Searches the assets as a person types into the search field. */
async function search(panel: MountedComponent, text: string) {
  const input = expectDefined(
    panel.root.querySelector<HTMLInputElement>('[data-test-id="assets-search"]'),
    'search'
  )
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settleFully(panel)
}

const assetItems = () => allByTestId('asset-item')
const assetOf = (id: string) =>
  expectDefined(document.querySelector<HTMLElement>(`[data-asset-id="${id}"]`), id)

/** A Button set whose variants Type=Secondary repeat, a Card component, and a documented, library-keyed set. */
function createAssets(store: EditorStore) {
  const pageNode = expectDefined(store.graph.getNode(store.state.currentPageId), 'page')
  const set = store.graph.createNode('COMPONENT_SET', pageNode.id, {
    name: 'Button',
    x: 80,
    y: 80,
    width: 260,
    height: 100,
    sourceLibraryKey: 'lk-test-library',
    symbolDescription: 'Reusable button component',
    symbolLinks: [{ uri: 'https://example.com/button', displayName: 'Button docs' }],
    componentPropertyDefinitions: [
      {
        id: 'prop:type',
        name: 'Type',
        type: 'VARIANT',
        defaultValue: 'Secondary',
        variantOptions: ['Primary', 'Secondary']
      }
    ]
  })
  const variant = (name: string, x: number, width: number, text?: string) => {
    const component = store.graph.createNode('COMPONENT', set.id, {
      name: `Type=${name}`,
      x,
      y: 0,
      width,
      height: 40,
      componentPropertyValues: { Type: name.split(' ')[0] ?? name }
    })
    if (text)
      store.graph.createNode('TEXT', component.id, { name: 'Label', text, width: 72, height: 20 })
    return component
  }
  const primary = variant('Primary', 0, 96, 'Primary')
  const secondary = variant('Secondary', 120, 132, 'Secondary')
  variant('Secondary duplicate', 280, 132)
  const card = store.graph.createNode('COMPONENT', pageNode.id, {
    name: 'Card',
    x: 80,
    y: 240,
    width: 160,
    height: 100
  })
  return { setId: set.id, primaryId: primary.id, secondaryId: secondary.id, cardId: card.id }
}

test('assets panel groups component sets and inserts the default variant', async () => {
  const store = createEditorStore()
  const ids = createAssets(store)
  const panel = await mountDocument(store)
  await settleFully(panel)
  button(panel.root, 'List view').click()
  await settleFully(panel)

  const assetsPanel = byTestId('assets-panel')
  expect(assetItems()).toHaveLength(2)
  expect(assetsPanel.textContent).toContain('Button')
  expect(assetsPanel.textContent).toContain('Card')
  expect(assetsPanel.textContent).not.toContain('Type=Primary')
  expect(assetsPanel.textContent).not.toContain('Type=Secondary')
  const buttonAsset = assetOf(ids.setId)
  expect(byTestId('asset-variant-summary', buttonAsset).textContent).toContain('Type')
  expect(byTestId('asset-library-badge', buttonAsset).getAttribute('aria-label')).toMatch(/\S/)
  expect(byTestId('asset-description', buttonAsset).textContent).toContain(
    'Reusable button component'
  )
  expect(byTestId('asset-docs', buttonAsset)).toBeDefined()
  expect(byTestId('asset-variant-conflict', buttonAsset).textContent).toContain(
    'Duplicate variant values'
  )

  const sizeBefore = store.graph.nodes.size
  buttonAsset.click()
  await until(
    panel,
    () => document.querySelector('[data-test-id="library-browser"]') !== null,
    'the browser'
  )
  const browser = byTestId('library-browser')
  expect(byTestId('library-browser-name', browser).textContent).toBe('Button')
  expect(byTestId('library-browser-description', browser).textContent).toContain(
    'Reusable button component'
  )
  expect(byTestId('library-browser-docs', browser).textContent).toContain('Button docs')
  expect(browser.querySelector('[role=img][aria-label="Button"]')).not.toBeNull()

  // Two variants share Type=Secondary, so the variants stage lists every variant rather than lay
  // the set out by its property; a variant switches the playground to it.
  const stage = byTestId('library-browser-stage', browser)
  const variantsTab = [...stage.querySelectorAll<HTMLElement>('*')].find(
    (element) => element.textContent?.trim() === 'Variants' && element.children.length === 0
  )
  pressMouse(expectDefined(variantsTab, 'Variants stage'))
  await settleFully(panel)
  expect(allByTestId('library-browser-variant', browser)).toHaveLength(3)
  pressMouse(expectDefined(allByTestId('library-browser-variant', browser)[1], 'second variant'))
  await settleFully(panel)
  const type = () => comboboxNamed(browser, 'Type')
  expect(type().textContent).toContain('Secondary')
  await chooseOption(panel, type(), 'Primary')
  expect(type().textContent).toContain('Primary')
  await chooseOption(panel, type(), 'Secondary')
  // Trying values happens on a private copy: the document is unchanged until Insert.
  expect(store.graph.nodes.size).toBe(sizeBefore)

  byTestId('library-browser-insert').click()
  await settleFully(panel)
  expect(document.querySelector('[data-test-id="library-browser"]')).toBeNull()
  const fromBrowser = selectedNode(store)
  expect(fromBrowser?.type).toBe('INSTANCE')
  expect(fromBrowser?.componentId).toBe(ids.secondaryId)
  expect(fromBrowser?.childTexts).toEqual(['Secondary'])

  await search(panel, 'card')
  expect(assetItems()).toHaveLength(1)
  expect(byTestId('assets-panel').textContent).toContain('Card')
  byTestId('asset-insert', assetOf(ids.cardId)).click()
  await settleFully(panel)
  const cardInstance = selectedNode(store)
  expect(cardInstance?.type).toBe('INSTANCE')
  expect(cardInstance?.componentId).toBe(ids.cardId)

  await search(panel, 'missing asset')
  expect(byTestId('assets-empty')).toBeDefined()
  expect(assetItems()).toHaveLength(0)

  await search(panel, 'button')
  expect(assetItems()).toHaveLength(1)
  byTestId('asset-insert', assetOf(ids.setId)).click()
  await settleFully(panel)
  const inserted = selectedNode(store)
  expect(inserted?.type).toBe('INSTANCE')
  // The spatially first variant is the documented default, regardless of property defaults.
  expect(inserted?.componentId).toBe(ids.primaryId)
  expect(inserted?.parentId).toBe(inserted?.pageId)
  expect(inserted?.width).toBe(96)
  expect(inserted?.childTexts).toEqual(['Primary'])

  const variantSection = section(panel.root, 'Variants')
  await chooseOption(panel, comboboxNamed(variantSection, 'Type'), 'Secondary')
  const switched = selectedNode(store)
  expect(switched?.componentId).toBe(ids.secondaryId)
  expect(switched?.width).toBe(132)
  expect(switched?.childTexts).toEqual(['Secondary'])
})

test('assets panel supports Figma-style views and component actions', async () => {
  const store = createEditorStore()
  store.state.panX = 0
  store.state.panY = 0
  store.state.zoom = 1
  const firstPageId = store.state.currentPageId
  const secondPage = store.graph.addPage('Components')
  const component = store.graph.createNode('COMPONENT', secondPage.id, {
    name: 'Toolbar button',
    x: 100,
    y: 120,
    width: 96,
    height: 40
  })
  const panel = await mountDocument(store)
  await settleFully(panel)

  const asset = assetOf(component.id)
  const heading = [...byTestId('assets-panel').querySelectorAll('h2')].find(
    (element) => element.textContent?.trim() === 'Components'
  )
  expect(heading).toBeDefined()
  const thumbnail = () =>
    expectDefined(asset.querySelector('[data-slot="asset-thumbnail"]'), 'thumbnail')
  expect(thumbnail().className).toMatch(/size-24/)

  button(panel.root, 'List view').click()
  await settleFully(panel)
  expect(thumbnail().className).toMatch(/size-10/)

  // A drag carries the component the asset stands for, as the canvas takes it in.
  // The browser hands the event its transfer; the window's drag events carry none.
  const transfer = new DataTransfer()
  const dragstart = new DragEvent('dragstart', { bubbles: true })
  Object.defineProperty(dragstart, 'dataTransfer', { value: transfer })
  asset.dispatchEvent(dragstart)
  expect(transfer.getData('application/x-openpencil-component')).toBe(component.id)
  expect(transfer.effectAllowed).toBe('copy')

  expect(store.state.currentPageId).toBe(firstPageId)
  asset.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
  await settleFully(panel)
  pressMouse(byTestId('asset-context-go-to-main'))
  await until(panel, () => store.state.currentPageId === secondPage.id, 'the main component page')
  expect({
    pageId: store.state.currentPageId,
    selectedId: [...store.state.selectedIds][0]
  }).toEqual({
    pageId: secondPage.id,
    selectedId: component.id
  })
})

test('assets insertion accounts for entered container coordinates', async () => {
  const store = createEditorStore()
  store.state.panX = 0
  store.state.panY = 0
  store.state.zoom = 1
  const pageId = store.state.currentPageId
  const frame = store.graph.createNode('FRAME', pageId, {
    name: 'Target Frame',
    x: 200,
    y: 150,
    width: 300,
    height: 240
  })
  const component = store.graph.createNode('COMPONENT', pageId, {
    name: 'Panel Card',
    x: 40,
    y: 40,
    width: 120,
    height: 60
  })
  store.state.enteredContainerId = frame.id
  const panel = await mountDocument(store)
  button(panel.root, 'List view').click()
  await settleFully(panel)
  byTestId('asset-insert', assetOf(component.id)).click()
  await settleFully(panel)

  const selected = expectDefined(
    store.graph.getNode([...store.state.selectedIds][0] ?? ''),
    'inserted'
  )
  const abs = store.graph.getAbsolutePosition(selected.id)
  const viewport = store.viewportCanvasCenter()
  const center = store.screenToCanvas(viewport.x, viewport.y)

  expect(selected.parentId).toBe(frame.id)
  expect(abs.x + selected.width / 2).toBeCloseTo(center.x, 1)
  expect(abs.y + selected.height / 2).toBeCloseTo(center.y, 1)
})
