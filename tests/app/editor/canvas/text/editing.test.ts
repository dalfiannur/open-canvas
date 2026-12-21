import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { show } from '#tests/helpers/components/canvas-view'
import { enterNumberField } from '#tests/helpers/components/interact'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { section, spinbutton } from '#tests/helpers/components/query'
import { openTextCanvas, type TextCanvas } from '#tests/helpers/components/text-canvas'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: TextCanvas
afterEach(() => canvas.unmount())

const selectedNode = () => {
  const [id] = canvas.store.state.selectedIds
  return id ? canvas.store.graph.getNode(id) : undefined
}
const pageChildren = () => canvas.store.graph.getChildren(canvas.store.state.currentPageId)

test('pressing T activates the text tool', async () => {
  canvas = await openTextCanvas()
  canvas.press('KeyT')
  expect(canvas.store.state.activeTool).toBe('TEXT')
})

test('clicking with the text tool creates a point text that auto-sizes', async () => {
  canvas = await openTextCanvas()
  canvas.press('KeyT')
  canvas.click(200, 200)

  const node = expectDefined(selectedNode(), 'selected text')
  expect(pageChildren().map((child) => child.id)).toContain(node.id)
  expect(node.type).toBe('TEXT')
  expect(node.textAutoResize).toBe('WIDTH_AND_HEIGHT')
  expect(node.fontSize).toBeGreaterThan(0)
  expect(node.fontFamily).toBeTruthy()
  expect(canvas.store.state.editingTextId).toBe(node.id)
})

test('dragging with the text tool creates a fixed-width text box', async () => {
  canvas = await openTextCanvas()
  canvas.press('KeyT')
  canvas.drag({ x: 300, y: 120 }, { x: 520, y: 240 })

  const node = expectDefined(selectedNode(), 'selected text box')
  expect(node.type).toBe('TEXT')
  expect(node.width).toBeCloseTo(220)
  expect(node.height).toBeCloseTo(120)
  expect(node.textAutoResize).toBe('NONE')
  expect(canvas.store.state.editingTextId).toBe(node.id)
})

test('the frame tool creates a frame', async () => {
  canvas = await openTextCanvas()
  canvas.draw('KeyF', 400, 100, 200, 150)

  const node = expectDefined(selectedNode(), 'selected frame')
  expect(node.type).toBe('FRAME')
  expect(node.width).toBeGreaterThan(0)
  expect(node.height).toBeGreaterThan(0)
})

test('undo removes a created text node', async () => {
  canvas = await openTextCanvas()
  const id = canvas.store.createShape('TEXT', 100, 300, 200, 30)
  canvas.store.graph.updateNode(id, { text: 'Hello World', fontSize: 24, fontFamily: 'Inter' })
  canvas.store.select([id])
  expect(selectedNode()).toMatchObject({ text: 'Hello World', fontSize: 24 })
  const before = pageChildren().length

  canvas.pressMod('KeyZ')

  expect(pageChildren()).toHaveLength(before - 1)
})

test('Enter opens text editing and selects all without erasing', async () => {
  canvas = await openTextCanvas()
  const id = canvas.store.createShape('TEXT', 300, 300, 200, 30)
  canvas.store.graph.updateNode(id, { text: 'Keep this text' })
  canvas.store.select([id])

  canvas.press('Enter')
  await until(canvas.typing, () => canvas.store.state.editingTextId === id, 'the text to open')

  expect(canvas.store.graph.getNode(id)?.text).toBe('Keep this text')
  const state = expectDefined(canvas.store.textEditor?.state, 'text editor state')
  expect([state.selectionAnchor, state.cursor].sort()).toEqual([0, 14])
})

test('the undo shortcut undoes a panel edit made while text is edited', async () => {
  canvas = await openTextCanvas(undefined, DesignPanel)
  show(canvas.store, { zoom: 1, panX: 0, panY: 0 })
  const id = canvas.store.createShape('TEXT', 300, 400, 200, 30)
  canvas.store.graph.updateNode(id, { text: 'Keep this text' })
  canvas.store.select([id])
  // Enter edits the text with every character selected.
  canvas.press('Enter')
  await until(canvas.typing, () => canvas.store.state.editingTextId === id, 'the text to open')
  const runs = () => canvas.store.graph.getNode(id)?.styleRuns
  expect(runs()).toEqual([])

  // Every character is selected, so the size styles them; Enter leaves the field.
  await canvas.settle()
  const size = spinbutton(section(document.body, 'Typography'), 'Font size')
  await enterNumberField(canvas.typing, size, '30')
  expect(runs()).toEqual([{ start: 0, length: 14, style: { fontSize: 30 } }])

  canvas.pressMod('KeyZ')
  expect(runs()).toEqual([])
})
