import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { Fill } from '@open-pencil/scene-graph'

import { at } from '#tests/helpers/components/canvas-view'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { openTextCanvas, type TextCanvas } from '#tests/helpers/components/text-canvas'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: TextCanvas
afterEach(() => canvas.unmount())

const WHITE: Fill[] = [
  { type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }
]
const selected = () => [...canvas.store.state.selectedIds]
const editing = () => canvas.store.state.editingTextId

/** A selected top-level card holding a text, directly or inside an inner frame (the `holderId` frame). */
function addFrameWithNestedText(inner = false) {
  const { graph, state } = canvas.store
  const frame = graph.createNode('FRAME', state.currentPageId, {
    name: 'Card',
    x: 100,
    y: 100,
    width: 240,
    height: 140,
    fills: WHITE
  })
  const holder = inner
    ? graph.createNode('FRAME', frame.id, {
        name: 'Inner',
        x: 10,
        y: 10,
        width: 220,
        height: 120,
        fills: [{ ...WHITE[0], color: { r: 0.9, g: 0.9, b: 0.9, a: 1 } }]
      })
    : frame
  const text = graph.createNode('TEXT', holder.id, {
    name: 'Nested label',
    text: 'Nested label',
    x: 20,
    y: 20,
    width: 140,
    height: 30,
    fontSize: 18
  })
  canvas.store.select([frame.id])
  return { frameId: frame.id, holderId: holder.id, textId: text.id }
}

function addTwoTopLevelTexts() {
  const { store } = canvas
  const first = store.createShape('TEXT', 200, 200, 150, 30)
  const second = store.createShape('TEXT', 200, 250, 150, 30)
  store.graph.updateNode(first, { text: 'First label', fontSize: 18 })
  store.graph.updateNode(second, { text: 'Second label', fontSize: 18 })
  store.select([first])
  return { first, second }
}

test('double-clicks reach nested text one level at a time and edit it last', async () => {
  canvas = await openTextCanvas()
  const ids = addFrameWithNestedText(true)
  const point = at(canvas.store, ids.textId, 5, 5)

  // Card is top-level, so a click reaches Inner; Inner's text takes a double-click to select and
  // another to edit, as in Figma.
  canvas.click(point.x, point.y)
  expect(selected()).toEqual([ids.holderId])
  canvas.dblclick(point.x, point.y)
  expect(selected()).toEqual([ids.textId])
  expect(editing()).toBeNull()
  canvas.dblclick(point.x, point.y)
  expect(editing()).toBe(ids.textId)
})

test('quick clicks reach nested text and select it; a double-click then edits', async () => {
  canvas = await openTextCanvas()
  const ids = addFrameWithNestedText(true)
  canvas.store.clearSelection()
  const point = at(canvas.store, ids.textId, 5, 5)

  // Card is top-level: click one reaches Inner, click two the text, click three keeps it.
  canvas.move(point.x, point.y)
  for (const [count, expected] of [ids.holderId, ids.textId, ids.textId].entries()) {
    canvas.down(undefined, count + 1)
    canvas.up(count + 1)
    expect(selected()).toEqual([expected])
  }
  expect(editing()).toBeNull()
  canvas.dblclick(point.x, point.y)
  expect(editing()).toBe(ids.textId)
})

test('double-clicking top-level text enters text edit mode', async () => {
  canvas = await openTextCanvas()
  const id = canvas.store.createShape('TEXT', 200, 200, 150, 30)
  canvas.store.graph.updateNode(id, { text: 'Hello World', fontSize: 18 })
  canvas.store.select([id])
  canvas.press('Escape')
  expect(selected()).toEqual([])

  const point = at(canvas.store, id, 75, 15)
  canvas.dblclick(point.x, point.y)
  expect(editing()).toBe(id)
})

test('single-clicking another text switches text edit target', async () => {
  canvas = await openTextCanvas()
  const ids = addTwoTopLevelTexts()
  const first = at(canvas.store, ids.first, 45, 15)
  canvas.dblclick(first.x, first.y)
  expect(editing()).toBe(ids.first)

  const second = at(canvas.store, ids.second, 50, 15)
  canvas.click(second.x, second.y)
  await until(canvas.typing, () => editing() === ids.second, 'the second text to be edited')
  expect(editing()).toBe(ids.second)
})

test('double-click drill enters nested text edit mode', async () => {
  canvas = await openTextCanvas()
  const ids = addFrameWithNestedText()
  const point = at(canvas.store, ids.textId, 5, 5)

  canvas.dblclick(point.x, point.y)

  expect(editing()).toBe(ids.textId)
  expect(selected()).toEqual([ids.textId])
})
