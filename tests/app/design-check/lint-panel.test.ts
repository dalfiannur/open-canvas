import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { toRaw } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { setDesignIssuesOnCanvas } from '@/app/settings/preferences/apply'
import { appPreferences, parseAppPreferences } from '@/app/settings/preferences/store'
import { closeTab } from '@/app/tabs'
import DesignCheckPanel from '@/components/design-check/DesignCheckPanel.vue'
import IssueMarkerTooltip from '@/components/design-check/IssueMarkerTooltip.vue'
import PagesPanel from '@/components/PagesPanel.vue'

import { installCodeDom } from '#tests/helpers/components/code/panel'
import { mountWithCollab } from '#tests/helpers/components/collab'
import {
  openPopup,
  pressKey,
  pressMouse,
  settleFully,
  wait
} from '#tests/helpers/components/interact'
import {
  mountLayers,
  layerRows,
  settleLayers,
  sizeLayersViewport
} from '#tests/helpers/components/layers'
import { until } from '#tests/helpers/components/libraries'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button, popupEntry } from '#tests/helpers/components/query'
import {
  closeMenus,
  menuEntry,
  mountMenuBar,
  openDocumentTab,
  openMenuBarMenu
} from '#tests/helpers/components/view-menu'

let restoreViewport: () => void
beforeAll(async () => {
  await installCodeDom()
  restoreViewport = sizeLayersViewport()
})
afterAll(async () => {
  restoreViewport()
  await uninstallDom()
})

const mounted: MountedComponent[] = []
const stores: EditorStore[] = []
let previous: typeof appPreferences.value | undefined
let tabId: string | undefined
afterEach(async () => {
  for (const panel of mounted.splice(0)) panel.unmount()
  if (tabId) void closeTab(tabId, 'discard')
  tabId = undefined
  for (const store of stores.splice(0)) store.dispose()
  if (previous) appPreferences.value = previous
  previous = undefined
  // Reka's menus close on timers; let them end while the page still exists.
  await wait(30)
})

/** A fresh profile: canvas markers off, no rule turned off, the default preset. */
function freshProfile() {
  previous ??= structuredClone(toRaw(appPreferences.value))
  appPreferences.value = parseAppPreferences(null)
}

const CARD = { x: 80, y: 120, width: 320, height: 200 }
const CLOSE_BUTTON = { x: 340, y: 140, width: 24, height: 20 }
const WHITE = {
  type: 'SOLID' as const,
  color: { r: 1, g: 1, b: 1, a: 1 },
  visible: true,
  opacity: 1
}
const BRAND = { r: 0.23, g: 0.51, b: 0.96, a: 1 }

interface Scene {
  store: EditorStore
  cardId: string
  captionId: string
  closeId: string
  swatchId: string
  brandId: string
}

/**
 * A card holding a pale caption (a contrast error), an unbound brand-coloured swatch (a variable
 * suggestion), and a close button too small to touch, with the brand colour a variable.
 */
function buildScene(): Scene {
  freshProfile()
  const store = createEditorStore()
  stores.push(store)
  const collection = store.graph.createCollection('Colors')
  const brand = store.graph.createVariable('Colors/Brand/500', 'COLOR', collection.id, BRAND)
  const pageId = store.state.currentPageId
  const card = store.graph.createNode('FRAME', pageId, { name: 'Card', ...CARD, fills: [WHITE] })
  const caption = store.graph.createNode('TEXT', card.id, {
    name: 'Caption',
    x: 24,
    y: 24,
    width: 200,
    height: 24,
    text: 'Pale caption',
    fontSize: 16,
    fills: [{ ...WHITE, color: { r: 0.82, g: 0.82, b: 0.82, a: 1 } }]
  })
  const swatch = store.graph.createNode('RECTANGLE', card.id, {
    name: 'Swatch',
    x: 24,
    y: 80,
    width: 96,
    height: 64,
    fills: [{ ...WHITE, color: BRAND }]
  })
  const close = store.graph.createNode('FRAME', card.id, {
    name: 'Close button',
    ...CLOSE_BUTTON,
    fills: [WHITE]
  })
  store.clearSelection()
  return {
    store,
    cardId: card.id,
    captionId: caption.id,
    closeId: close.id,
    swatchId: swatch.id,
    brandId: brand.id
  }
}

/** The Lint panel over `store`, open, once its check has listed the first issues. */
async function openLint(store: EditorStore) {
  const panel = await mountInStore(DesignCheckPanel, { active: true }, store)
  mounted.push(panel)
  await until(panel, () => panel.root.querySelector('[data-rule-id]') !== null, 'the issues')
  return panel
}

const rowOf = (panel: MountedComponent, nodeId: string) =>
  panel.root.querySelector<HTMLElement>(`button[data-node-id="${nodeId}"]`)
const needRow = (panel: MountedComponent, nodeId: string) =>
  expectDefined(rowOf(panel, nodeId), `row of ${nodeId}`)
/** The list item that holds a row and the actions beside it. */
const itemOf = (row: HTMLElement) => expectDefined(row.closest('li'), 'list item')
const groupOf = (panel: MountedComponent, rule: string) =>
  expectDefined(panel.root.querySelector<HTMLElement>(`[data-rule-id="${rule}"]`), rule)

test('Lint lists issues by rule and connects rows to the canvas', async () => {
  const scene = buildScene()
  const panel = await openLint(scene.store)
  const text = panel.root.textContent ?? ''

  expect(text).toContain('Small touch target')
  expect(text).toContain('Unbound color')
  const caption = needRow(panel, scene.captionId)
  expect(caption.textContent).toContain('Caption')
  expect(caption.textContent).toContain(':1')

  itemOf(caption).dispatchEvent(new MouseEvent('mouseenter'))
  expect(scene.store.state.designIssues?.highlight?.nodeId).toBe(scene.captionId)

  pressMouse(caption)
  await settleFully(panel)
  expect([...scene.store.state.selectedIds]).toEqual([scene.captionId])
  expect(needRow(panel, scene.captionId).getAttribute('aria-current')).toBe('true')

  itemOf(caption).dispatchEvent(new MouseEvent('mouseleave'))
  expect(scene.store.state.designIssues?.highlight?.nodeId ?? null).toBeNull()
})

/** Opens a rule's group by its title, as a click on its header does. */
async function openGroup(panel: MountedComponent, title: string) {
  const heading = expectDefined(
    [...panel.root.querySelectorAll<HTMLElement>('span')].find(
      (span) => span.textContent?.trim() === title
    ),
    `group ${title}`
  )
  pressMouse(heading)
  await settleFully(panel)
}

const has = (panel: MountedComponent, text: string) => panel.root.textContent?.includes(text)

test('Binding a suggested variable resolves the issue and undoes in one step', async () => {
  const scene = buildScene()
  const panel = await openLint(scene.store)
  // Suggestions start collapsed; binding tokens is one of them.
  await openGroup(panel, 'Unbound color')
  const swatch = needRow(panel, scene.swatchId)
  expect(swatch.textContent).toContain('Brand/500')

  // The fix is a sibling of the row button, in the same list item.
  pressMouse(button(itemOf(swatch), 'Bind to Colors/Brand/500'))
  await settleFully(panel)

  await until(panel, () => !has(panel, 'Unbound color'), 'the issue to be resolved')
  expect(scene.store.graph.getNode(scene.swatchId)?.boundVariables['fills/0/color']).toBe(
    scene.brandId
  )

  scene.store.undo.undo()
  scene.store.designCheck.checkNow()
  await until(panel, () => has(panel, 'Unbound color') === true, 'the issue to come back')
})

test('A suggestion applies to its row only', async () => {
  const scene = buildScene()
  const note = scene.store.graph.createNode('TEXT', scene.cardId, {
    name: 'Footnote',
    x: 24,
    y: 160,
    width: 200,
    height: 14,
    text: 'Small print',
    fontSize: 10,
    fills: [{ ...WHITE, color: { r: 0, g: 0, b: 0, a: 1 } }]
  })
  const panel = await openLint(scene.store)
  expect(has(panel, 'Small text')).toBe(true)

  pressMouse(button(itemOf(needRow(panel, note.id)), 'Change to 12 px'))
  await settleFully(panel)

  await until(panel, () => !has(panel, 'Small text'), 'the issue to be resolved')
  expect(scene.store.graph.getNode(note.id)?.fontSize).toBe(12)
})

test('A rule can be turned off from its group and turned back on from the rules menu', async () => {
  const scene = buildScene()
  const panel = await openLint(scene.store)
  const group = groupOf(panel, 'touch-target-size')

  await openPopup(panel, button(group, 'Rule actions'))
  pressKey(popupEntry('menuitem', 'Turn off rule'), 'Enter')
  await settleFully(panel)
  await until(panel, () => !has(panel, 'Small touch target'), 'the rule to be off')

  await openPopup(panel, button(panel.root, 'Rules'))
  pressKey(popupEntry('menuitem', 'Turn on 1 turned-off rules'), 'Enter')
  await settleFully(panel)
  await until(panel, () => has(panel, 'Small touch target') === true, 'the rule to be on')
})

/** Sixty small notes in a grid, each too small to read. */
function addNotes(store: EditorStore): string[] {
  return Array.from(
    { length: 60 },
    (_, index) =>
      store.graph.createNode('TEXT', store.state.currentPageId, {
        name: `Note ${index + 1}`,
        text: 'Note',
        fontSize: 8,
        x: 40 + (index % 6) * 100,
        y: 60 + Math.floor(index / 6) * 50,
        width: 40,
        height: 10
      }).id
  )
}

test('A group lists its first rows and shows the rest on request', async () => {
  freshProfile()
  const store = createEditorStore()
  stores.push(store)
  addNotes(store)
  const panel = await openLint(store)
  const rows = () => groupOf(panel, 'min-text-size').querySelectorAll('[data-issue-id]')
  expect(rows()).toHaveLength(50)

  pressMouse(button(panel.root, 'Show 10 more'))
  await settleFully(panel)

  expect(rows()).toHaveLength(60)
})

/** The filter button that lists the ignored findings. */
const ignoredFilter = (panel: MountedComponent) =>
  [...panel.root.querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
    (candidate.getAttribute('aria-label') ?? candidate.textContent?.trim() ?? '').startsWith(
      'Ignored: '
    )
  )

/** The issue id of the caption's contrast finding. */
const contrastIssue = (scene: Scene) => `color-contrast:${scene.captionId}:0`
const issueRow = (panel: MountedComponent, id: string) =>
  panel.root.querySelector<HTMLElement>(`[data-issue-id="${id}"]`)
/** The ignored caption finding's row, once the ignored filter lists it. */
const ignoredRow = (panel: MountedComponent, scene: Scene) =>
  panel.root.querySelector<HTMLElement>(
    `[data-node-id="${scene.captionId}"][data-rule-id="color-contrast"][data-ignored]`
  )

test('A finding can be ignored from its row and restored from the ignored filter', async () => {
  const scene = buildScene()
  const panel = await openLint(scene.store)
  pressMouse(button(panel.root, 'Page'))
  await settleFully(panel)
  const id = contrastIssue(scene)
  expect(issueRow(panel, id)?.textContent).toContain('Card')

  pressMouse(button(itemOf(expectDefined(issueRow(panel, id), 'contrast row')), 'Ignore issue'))
  await settleFully(panel)
  await until(panel, () => issueRow(panel, id) === null, 'the finding to be ignored')

  pressMouse(expectDefined(ignoredFilter(panel), 'Ignored filter'))
  await settleFully(panel)
  const ignored = expectDefined(ignoredRow(panel, scene), 'ignored row')

  pressMouse(button(itemOf(ignored), 'Restore issue'))
  await settleFully(panel)
  await until(panel, () => issueRow(panel, id) !== null, 'the finding to be restored')
  expect(issueRow(panel, id)?.hasAttribute('data-ignored')).toBe(false)
})

test('An ignore stays restorable after its layer is fixed', async () => {
  const scene = buildScene()
  const panel = await openLint(scene.store)
  pressMouse(button(panel.root, 'Page'))
  await settleFully(panel)
  const id = contrastIssue(scene)
  pressMouse(button(itemOf(expectDefined(issueRow(panel, id), 'contrast row')), 'Ignore issue'))
  await settleFully(panel)
  await until(panel, () => issueRow(panel, id) === null, 'the finding to be ignored')

  const black = { ...WHITE, color: { r: 0, g: 0, b: 0, a: 1 } }
  scene.store.updateNode(scene.captionId, { fills: [black] } satisfies Partial<SceneNode>)
  scene.store.designCheck.checkNow()

  pressMouse(expectDefined(ignoredFilter(panel), 'Ignored filter'))
  await settleFully(panel)
  await until(panel, () => ignoredRow(panel, scene) !== null, 'the ignored finding')
  expect(ignoredRow(panel, scene)?.textContent).toContain('Caption')

  pressMouse(
    button(itemOf(expectDefined(ignoredRow(panel, scene), 'ignored row')), 'Restore issue')
  )
  await settleFully(panel)
  await until(panel, () => ignoredRow(panel, scene) === null, 'the ignore to be restored')
  expect(issueRow(panel, id)).toBeNull()
})

/** How many markers the canvas would draw. */
const markerCount = (store: EditorStore) => store.state.designIssues?.markers.length ?? 0

test('a fresh profile opens with canvas markers and page badges off', async () => {
  const scene = buildScene()
  const layers = await mountLayers(scene.store)
  mounted.push(layers)
  await settleLayers(layers)

  expect(scene.store.designCheck.enabled.value).toBe(false)
  expect(markerCount(scene.store)).toBe(0)
  expect(document.querySelectorAll('[data-issue-severity]')).toHaveLength(0)

  tabId = openDocumentTab(scene.store)
  const bar = await mountMenuBar(scene.store)
  mounted.push(bar)
  await openMenuBarMenu(bar, 'View')
  expect(menuEntry('menuitemcheckbox', 'Design issues').getAttribute('aria-checked')).toBe('false')
  await closeMenus(bar)
})

test('Other pages are checked for the page list and the Document scope', async () => {
  const scene = buildScene()
  setDesignIssuesOnCanvas(true)
  const checkout = scene.store.graph.addPage('Checkout')
  const cart = scene.store.graph.createNode('FRAME', checkout.id, {
    name: 'Cart',
    width: 300,
    height: 160,
    fills: [WHITE]
  })
  const cartCaption = scene.store.graph.createNode('TEXT', cart.id, {
    name: 'Cart caption',
    x: 20,
    y: 20,
    width: 200,
    height: 24,
    text: 'Pale',
    fontSize: 16,
    fills: [{ ...WHITE, color: { r: 0.85, g: 0.85, b: 0.85, a: 1 } }]
  })
  tabId = openDocumentTab(scene.store)
  const pages = await mountWithCollab(PagesPanel, {}, scene.store)
  mounted.push(pages)
  const badge = () =>
    [...pages.root.querySelectorAll<HTMLElement>('[data-test-id=pages-item]')]
      .find((item) => item.textContent?.includes('Checkout'))
      ?.querySelector<HTMLElement>('[data-issue-severity=error]')
  await until(pages, () => badge() != null, 'the page badge')
  expect(badge()?.textContent?.trim()).toBe('1')
  expect(badge()?.getAttribute('aria-label')).toBe('Errors: 1')

  const panel = await openLint(scene.store)
  pressMouse(button(panel.root, 'Document'))
  await settleFully(panel)
  await until(panel, () => rowOf(panel, cartCaption.id) !== null, 'the other page row')
  expect(needRow(panel, cartCaption.id).textContent).toContain('On Checkout')

  pressMouse(needRow(panel, cartCaption.id))
  await until(
    panel,
    () => scene.store.graph.getNode(scene.store.state.currentPageId)?.name === 'Checkout',
    'the page switch'
  )
  expect([...scene.store.state.selectedIds]).toEqual([cartCaption.id])
})

test('Canvas markers and Layers panel marks can be turned off from the View menu', async () => {
  const scene = buildScene()
  setDesignIssuesOnCanvas(true)
  tabId = openDocumentTab(scene.store)
  const layers = await mountLayers(scene.store)
  mounted.push(layers)
  await until(layers, () => markerCount(scene.store) > 0, 'the markers')
  await settleLayers(layers)
  // The card is collapsed in the Layers panel, so it shows the error inside it as a dot.
  const cardMark = () =>
    layerRows(layers.root)
      .find((row) => row.textContent?.includes('Card'))
      ?.querySelector<HTMLElement>('[data-issue-severity=error]')
  expect(cardMark()).not.toBeNull()
  expect(cardMark()?.getAttribute('aria-label')).toBe('Contains errors or warnings')

  const bar = await mountMenuBar(scene.store)
  mounted.push(bar)
  await openMenuBarMenu(bar, 'View')
  const toggle = menuEntry('menuitemcheckbox', 'Design issues')
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  pressKey(toggle, 'Enter')
  await settleFully(bar)
  await until(layers, () => markerCount(scene.store) === 0, 'the markers to go')
  await settleLayers(layers)
  expect(cardMark() ?? null).toBeNull()

  await openMenuBarMenu(bar, 'View')
  pressKey(menuEntry('menuitemcheckbox', 'Design issues'), 'Enter')
  await settleFully(bar)
  await until(layers, () => markerCount(scene.store) > 0, 'the markers to return')
})

test('A marker tooltip shows where its layer sits as the container is renamed', async () => {
  const scene = buildScene()
  setDesignIssuesOnCanvas(true)
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  const marker = {
    key: scene.closeId,
    nodeIds: [scene.closeId],
    severity: 'warning' as const,
    count: 1,
    rect: { x: 0, y: 0, width: 16, height: 16 },
    anchor: { x: 0, y: 0 }
  }
  const tooltip = await mountInStore(IssueMarkerTooltip, { marker, canvas }, scene.store)
  mounted.push(tooltip)
  await until(tooltip, () => markerCount(scene.store) > 0, 'the markers')
  const content = () =>
    document.querySelector<HTMLElement>('[data-test-id=issue-marker-tooltip]')?.textContent ?? ''
  await until(tooltip, () => content().includes('Close button'), 'the tooltip')
  expect(content()).toContain('Small touch target')
  expect(content()).toContain('Card')

  scene.store.updateNode(scene.cardId, { name: 'Sample Panel' })
  scene.store.designCheck.checkNow()

  await until(tooltip, () => content().includes('Sample Panel'), 'the new container name')
  canvas.remove()
})
