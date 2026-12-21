import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasMenu, type CanvasMenuHarness } from '#tests/helpers/components/context-menu'
import { settleFully } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'

beforeAll(async () => {
  await loadCanvasResources()
  installDom()
})
afterAll(uninstallDom)

let open: { harness: CanvasMenuHarness; store: EditorStore } | undefined
afterEach(() => {
  open?.harness.panel.unmount()
  open?.store.dispose()
  open = undefined
})

/** A canvas over an empty document, with its right-click menu. */
async function canvasMenu() {
  const store = createEditorStore()
  await attachCanvas(store)
  const harness = await mountCanvasMenu(store)
  open = { harness, store }
  return { store, ...harness }
}

const pageChildren = (store: EditorStore) =>
  store.graph.getChildren(store.state.currentPageId).map((node) => ({
    id: node.id,
    type: node.type,
    visible: node.visible,
    locked: node.locked
  }))

/** A rectangle at 200, 200 sized 120 by 80, as the canvas shows it, and the point inside it to press. */
function drawRect(store: EditorStore) {
  const id = store.createShape('RECTANGLE', 200, 200, 120, 80)
  return { id, x: 250, y: 230 }
}

test('right-click on empty canvas shows the menu with the clipboard commands', async () => {
  const { rightClick, menu, item } = await canvasMenu()
  await rightClick(500, 400)

  expect(menu()).not.toBeNull()
  expect(item('context-copy')).not.toBeNull()
})

test('right-clicking a shape selects it and opens the menu', async () => {
  const { store, rightClick, menu } = await canvasMenu()
  const { x, y } = drawRect(store)
  store.clearSelection()

  await rightClick(x, y)

  expect(store.state.selectedIds.size).toBe(1)
  expect(menu()).not.toBeNull()
})

test('the menu of a shape offers its commands, and no boolean operation for one layer', async () => {
  const { store, rightClick, item } = await canvasMenu()
  const { x, y } = drawRect(store)
  await rightClick(x, y)

  for (const id of [
    'context-copy',
    'context-cut',
    'context-duplicate',
    'context-delete',
    'context-group',
    'context-bring-to-front',
    'context-send-to-back',
    'context-toggle-visibility',
    'context-toggle-lock',
    'context-flatten',
    'context-outline-stroke'
  ]) {
    expect(item(id), id).not.toBeNull()
  }
  expect(item('context-boolean-union')).toBeNull()
})

test('Duplicate in the menu adds a layer', async () => {
  const { store, rightClick, choose } = await canvasMenu()
  const { x, y } = drawRect(store)
  const before = pageChildren(store).length

  await rightClick(x, y)
  await choose('context-duplicate')

  expect(pageChildren(store).length).toBe(before + 1)
})

test('Show/Hide in the menu hides the layer, and the command shows it again', async () => {
  const { store, rightClick, choose } = await canvasMenu()
  const { id, x, y } = drawRect(store)
  store.select([id])

  await rightClick(x, y)
  await choose('context-toggle-visibility')
  expect(store.graph.getNode(id)?.visible).toBe(false)

  // A hidden layer cannot be hit, so it is selected and toggled through the store.
  store.toggleVisibility()
  expect(store.graph.getNode(id)?.visible).toBe(true)
})

test('Lock in the menu locks the layer, and a right-click on it unlocks it', async () => {
  const { store, rightClick, choose } = await canvasMenu()
  const { id, x, y } = drawRect(store)

  await rightClick(x, y)
  await choose('context-toggle-lock')
  expect(pageChildren(store).some((child) => child.locked)).toBe(true)

  await rightClick(x, y)
  await choose('context-toggle-lock')
  expect(store.graph.getNode(id)?.locked).toBe(false)
  expect(pageChildren(store).every((child) => !child.locked)).toBe(true)
})

test('Delete in the menu removes the layer', async () => {
  const { store, rightClick, choose } = await canvasMenu()
  const { x, y } = drawRect(store)
  const before = pageChildren(store).length

  await rightClick(x, y)
  await choose('context-delete')

  expect(pageChildren(store).length).toBe(before - 1)
})

test('Group in the menu groups the selection, and ungrouping restores the layers', async () => {
  const { store, rightClick, choose } = await canvasMenu()
  store.createShape('RECTANGLE', 100, 100, 60, 60)
  store.createShape('RECTANGLE', 200, 100, 60, 60)
  store.selectAll()

  await rightClick(130, 130)
  await choose('context-group')
  const group = expectDefined(
    pageChildren(store).find((child) => child.type === 'GROUP'),
    'group'
  )

  // Groups are click-through, so ungroup through the store.
  store.select([group.id])
  store.ungroupSelected()
  const children = pageChildren(store)
  expect(children.every((child) => child.type !== 'GROUP')).toBe(true)
  expect(children.length).toBe(2)
})

test('Create component in the menu turns the layer into a component', async () => {
  const { store, rightClick, choose } = await canvasMenu()
  store.createShape('RECTANGLE', 100, 100, 60, 60)
  await rightClick(130, 130)
  await choose('context-create-component')

  expect(pageChildren(store).some((child) => child.type === 'COMPONENT')).toBe(true)
})

// Figma desktop 126 outlines a fill-only layer into a vector of its fill.
test('Outline stroke is offered for fill-only shapes, as in Figma', async () => {
  const { store, rightClick, item } = await canvasMenu()
  const { x, y } = drawRect(store)
  await rightClick(x, y)

  const outline = expectDefined(item('context-outline-stroke'), 'outline stroke')
  expect(outline.hasAttribute('data-disabled')).toBe(false)
})

test('Copy/Paste as is a submenu of the copy formats', async () => {
  const { store, rightClick, item, panel } = await canvasMenu()
  const { x, y } = drawRect(store)
  await rightClick(x, y)

  const trigger = expectDefined(item('context-copy-paste-as'), 'Copy/Paste as')
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  await settleFully(panel)

  expect(item('context-copy-as-svg')).not.toBeNull()
  expect(item('context-copy-as-jsx')).not.toBeNull()
})
