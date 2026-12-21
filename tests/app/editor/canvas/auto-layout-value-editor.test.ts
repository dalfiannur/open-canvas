import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import { scrubNumberField, testIdIn } from '#tests/helpers/components/auto-layout'
import {
  mountEditorCanvas,
  releaseEditorCanvas,
  type MountedEditorCanvas
} from '#tests/helpers/components/editor-canvas'
import { settleFully } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'

beforeAll(async () => {
  await loadCanvasResources()
  installDom()
})
afterAll(uninstallDom)

let mounted: MountedEditorCanvas | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  releaseEditorCanvas()
})

/** A column frame with two children, selected, on a canvas at the page's origin. */
async function selectedColumn() {
  const store = createEditorStore()
  await attachCanvas(store)
  store.state.panX = 0
  store.state.panY = 0
  store.state.zoom = 1
  const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Padding editor frame',
    x: 160,
    y: 120,
    width: 280,
    height: 160,
    layoutMode: 'VERTICAL',
    itemSpacing: 8,
    paddingTop: 20,
    paddingRight: 20,
    paddingBottom: 20,
    paddingLeft: 20
  })
  store.graph.createNode('RECTANGLE', frame.id, {
    name: 'Child',
    x: 180,
    y: 140,
    width: 120,
    height: 40
  })
  store.graph.createNode('RECTANGLE', frame.id, {
    name: 'Second child',
    x: 180,
    y: 188,
    width: 120,
    height: 40
  })
  store.runLayoutForNode(frame.id)
  store.select([frame.id])
  const canvas = await mountEditorCanvas(store)
  mounted = canvas
  const node = () => store.graph.getNode(frame.id)
  const editor = () =>
    document.body.querySelector<HTMLElement>('[data-test-id="auto-layout-value-editor"]')
  /** Double-clicks the frame's top padding, where its handle is. */
  const openOnPadding = async () => {
    canvas.move(300, 130)
    canvas.dblclick(300, 130)
    await settleFully(canvas)
  }
  const scrub = async () => {
    const field = testIdIn(editor() ?? document.body, 'auto-layout-value-input')
    await scrubNumberField(canvas, field, 40)
    await settleFully(canvas)
  }
  return { store, canvas, frameId: frame.id, node, editor, openOnPadding, scrub }
}

test('double-clicking an auto-layout padding handle opens a scrub editor', async () => {
  const { store, node, editor, openOnPadding, scrub } = await selectedColumn()

  await openOnPadding()
  expect(editor()).not.toBeNull()

  await scrub()

  expect(editor()).toBeNull()
  expect(node()?.paddingTop).toBeGreaterThan(20)

  store.undoAction()
  expect(node()?.paddingTop).toBe(20)
})

test('clicking the canvas closes the auto-layout padding editor', async () => {
  const { canvas, editor, openOnPadding } = await selectedColumn()

  await openOnPadding()
  expect(editor()).not.toBeNull()

  canvas.click(80, 80)
  await settleFully(canvas)
  expect(editor()).toBeNull()
})

test('a click on the selected frame closes the editor and keeps the frame selected', async () => {
  const { store, canvas, frameId, editor, openOnPadding } = await selectedColumn()

  await openOnPadding()
  expect(editor()).not.toBeNull()

  // In the frame's right padding: the press does not leave the selection, so only the click closes.
  canvas.click(430, 200)
  await settleFully(canvas)
  expect(editor()).toBeNull()
  expect([...store.state.selectedIds]).toEqual([frameId])
})

test('auto-layout padding editor follows canvas pan while open', async () => {
  const { store, canvas, editor, openOnPadding } = await selectedColumn()

  await openOnPadding()
  const placed = () =>
    editor()?.closest<HTMLElement>('[data-reka-popper-content-wrapper]')?.style.transform
  const before = placed()
  expect(before).toBeDefined()

  store.pan(40, 0)
  await settleFully(canvas)

  const x = (transform: string | undefined) =>
    Number(/translate\(([-\d.]+)px/.exec(transform ?? '')?.[1])
  expect(x(placed())).toBeGreaterThan(x(before) + 20)
})

test('double-clicking an auto-layout gap edits it like a padding, as in Figma', async () => {
  const { store, canvas, frameId, editor, scrub } = await selectedColumn()

  // The gap between the two children: the frame's padding top, a 40 px child, then 8 px.
  canvas.move(300, 120 + 20 + 40 + 4)
  canvas.dblclick(300, 120 + 20 + 40 + 4)
  await settleFully(canvas)
  expect(editor()).not.toBeNull()
  expect(editor()?.querySelector('[role=spinbutton]')?.getAttribute('aria-valuenow')).toBe('8')

  await scrub()
  expect(editor()).toBeNull()
  expect(store.graph.getNode(frameId)?.itemSpacing).toBeGreaterThan(8)

  store.undoAction()
  expect(store.graph.getNode(frameId)?.itemSpacing).toBe(8)
})

test('selecting another layer closes the value editor and keeps the value it had', async () => {
  const { store, canvas, node, editor, openOnPadding, scrub } = await selectedColumn()

  await openOnPadding()
  await scrub()
  await openOnPadding()
  expect(editor()).not.toBeNull()
  const committed = node()?.paddingTop

  store.clearSelection()
  await settleFully(canvas)
  expect(editor()).toBeNull()
  expect(node()?.paddingTop).toBe(committed)
})

test('deleting the frame closes its value editor', async () => {
  const { store, canvas, frameId, editor, openOnPadding } = await selectedColumn()

  await openOnPadding()
  expect(editor()).not.toBeNull()

  store.graph.deleteNode(frameId)
  await settleFully(canvas)
  expect(editor()).toBeNull()
})
