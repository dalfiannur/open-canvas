import { expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

/** A frame called Container holding a rectangle, beside a rectangle on the page that is selected. */
function frameWithChildAndLooseRect() {
  const store = createEditorStore()
  const pageId = store.state.currentPageId
  const frameId = store.createShape('FRAME', 50, 50, 300, 200, pageId)
  store.graph.updateNode(frameId, { name: 'Container' })
  const childId = store.createShape('RECTANGLE', 10, 10, 80, 60, frameId)
  store.graph.updateNode(childId, { name: 'Inner Rect' })
  const looseId = store.createShape('RECTANGLE', 400, 50, 60, 60)
  store.select([looseId])
  return { store, pageId, frameId, childId }
}

/** Copies the selection, then selects `then` and pastes what was copied. */
async function copyThenPasteWith(store: EditorStore, then: readonly string[]) {
  const { html } = await store.prepareCopy()
  store.select([...then])
  if (html) await store.pasteFromHTML(html)
}

const childrenOf = (store: EditorStore, id: string) =>
  store.graph.getChildren(id).map((node) => ({ name: node.name, parentId: node.parentId }))

test('paste into selected frame places node as child', async () => {
  const { store, frameId } = frameWithChildAndLooseRect()

  await copyThenPasteWith(store, [frameId])

  const pasted = childrenOf(store, frameId).find((child) => child.name === 'Rectangle 1')
  expect(pasted).toBeDefined()
  expect(pasted?.parentId).toBe(frameId)
})

test('paste with child selected places node as sibling in parent frame', async () => {
  const { store, frameId, childId } = frameWithChildAndLooseRect()

  await copyThenPasteWith(store, [childId])

  const [pasted] = [...store.state.selectedIds]
  expect(store.graph.getNode(expectDefined(pasted, 'pasted layer'))?.parentId).toBe(frameId)
  expect(store.graph.getChildren(frameId).length).toBeGreaterThanOrEqual(2)
})

test('paste with no selection places on page', async () => {
  const store = createEditorStore()
  const id = store.createShape('RECTANGLE', 100, 100, 60, 60)
  store.select([id])

  const { html } = await store.prepareCopy()
  store.clearSelection()
  if (html) await store.pasteFromHTML(html)

  const [pasted] = [...store.state.selectedIds]
  expect(pasted).not.toBe(id)
  expect(store.graph.getNode(expectDefined(pasted, 'pasted layer'))?.parentId).toBe(
    store.state.currentPageId
  )
})
