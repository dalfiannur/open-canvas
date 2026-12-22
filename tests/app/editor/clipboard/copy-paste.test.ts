import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { mountAppKeyboard, type AppKeyboard } from '#tests/helpers/components/app/keyboard'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

const mounted: MountedComponent[] = []
afterEach(() => {
  for (const panel of mounted.splice(0)) panel.unmount()
})

/** An empty document with the app's keyboard over it. */
async function openDocument() {
  const store = createEditorStore()
  const keys = await mountAppKeyboard(store)
  mounted.push(keys.panel)
  return { store, keys }
}

/** Draws a rectangle, which is then the selection. */
function drawRect(store: EditorStore, x: number, y: number, width: number, height: number) {
  const id = store.createShape('RECTANGLE', x, y, width, height)
  store.select([id])
  return id
}

const pageChildCount = (store: EditorStore) =>
  store.graph.getChildren(store.state.currentPageId).length

const duplicate = (keys: AppKeyboard) => keys.pressMod('d', 'KeyD')
const undo = (keys: AppKeyboard) => keys.pressMod('z', 'KeyZ')

function selectedNodes(store: EditorStore) {
  return [...store.state.selectedIds].map((id) => {
    const node = store.graph.getNode(id)
    if (!node) throw new Error(`Missing layer ${id}`)
    return node
  })
}

test('copy + paste via store duplicates a shape and selects the pasted one', async () => {
  const { store } = await openDocument()
  drawRect(store, 100, 100, 120, 80)
  const countBefore = pageChildCount(store)

  const { html } = await store.prepareCopy()
  if (html) await store.pasteFromHTML(html)

  expect(pageChildCount(store)).toBe(countBefore + 1)
  const nodes = selectedNodes(store)
  expect(nodes).toHaveLength(1)
  expect(nodes[0]?.name).toBe('Rectangle 1')
})

test('⌘D duplicates in place', async () => {
  const { store, keys } = await openDocument()
  drawRect(store, 200, 200, 100, 80)
  const countBefore = pageChildCount(store)

  duplicate(keys)

  expect(pageChildCount(store)).toBe(countBefore + 1)
  expect(store.state.selectedIds.size).toBe(1)
})

test('duplicate preserves fills', async () => {
  const { store, keys } = await openDocument()
  const id = drawRect(store, 200, 200, 100, 80)
  store.updateNodeWithUndo(
    id,
    {
      fills: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0.5, b: 1, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL'
        }
      ]
    },
    'Set fill'
  )

  duplicate(keys)

  const [copy] = selectedNodes(store)
  expect(copy?.id).not.toBe(id)
  expect(copy?.fills[0]?.color.b).toBeCloseTo(1, 1)
})

test('cut removes original', async () => {
  const { store } = await openDocument()
  drawRect(store, 100, 100, 80, 60)
  expect(pageChildCount(store)).toBe(1)

  await store.prepareCopy()
  store.deleteSelected()

  expect(pageChildCount(store)).toBe(0)
})

test('multiple pastes can all be undone', async () => {
  const { store, keys } = await openDocument()
  drawRect(store, 100, 100, 80, 60)
  expect(pageChildCount(store)).toBe(1)

  for (let i = 0; i < 3; i++) duplicate(keys)
  expect(pageChildCount(store)).toBe(4) // 1 original + 3 duplicates

  for (let i = 0; i < 3; i++) undo(keys)
  expect(pageChildCount(store)).toBe(1) // back to original only
})

test('multi-select duplicate creates copies of all', async () => {
  const { store, keys } = await openDocument()
  drawRect(store, 100, 100, 60, 60)
  drawRect(store, 200, 100, 60, 60)
  store.selectAll()
  expect(store.state.selectedIds.size).toBe(2)
  const countBefore = pageChildCount(store)

  duplicate(keys)

  expect(pageChildCount(store)).toBe(countBefore + 2)
})
