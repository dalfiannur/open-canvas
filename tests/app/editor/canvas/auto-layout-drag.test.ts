import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'

beforeAll(async () => {
  // CanvasKit and the fonts load before the window, which sends them down the browser's paths.
  await loadCanvasResources()
  installDom()
})
afterAll(uninstallDom)

let input: CanvasInput | undefined
afterEach(() => {
  input?.unmount()
  input = undefined
})

/**
 * A row frame of two instances, the second holding a text layer that is selected: a press on the
 * label is a press inside the selection, which drags the instance it belongs to.
 */
async function rowWithSelectedLabel() {
  const store = createEditorStore()
  await attachCanvas(store)
  const pageId = store.state.currentPageId
  const frame = store.graph.createNode('FRAME', pageId, {
    name: 'Auto Row',
    x: 100,
    y: 100,
    width: 360,
    height: 80,
    layoutMode: 'HORIZONTAL',
    itemSpacing: 20,
    paddingTop: 10,
    paddingRight: 10,
    paddingBottom: 10,
    paddingLeft: 10
  })
  const first = store.graph.createNode('INSTANCE', frame.id, {
    name: 'First item',
    x: 110,
    y: 110,
    width: 120,
    height: 60
  })
  store.graph.createNode('TEXT', first.id, {
    name: 'First label',
    text: 'First',
    x: 8,
    y: 8,
    width: 80,
    height: 24
  })
  const second = store.graph.createNode('INSTANCE', frame.id, {
    name: 'Second item',
    x: 250,
    y: 110,
    width: 120,
    height: 60
  })
  const secondText = store.graph.createNode('TEXT', second.id, {
    name: 'Second label',
    text: 'Second',
    x: 8,
    y: 8,
    width: 80,
    height: 24
  })
  store.runLayoutForNode(frame.id)
  store.select([secondText.id])
  input = await mountCanvasInput(store)
  const childIds = () => store.graph.getNode(frame.id)?.childIds ?? []
  return { store, input, childIds, first: first.id, second: second.id }
}

test('dragging selected nested instance content reorders its auto-layout item', async () => {
  const { input: canvas, childIds, first, second } = await rowWithSelectedLabel()

  // From the label's middle: its edges, a few pixels in, resize it instead.
  canvas.drag({ x: 298, y: 130 }, { x: 158, y: 130 }, 12)

  expect(childIds()).toEqual([second, first])
})

test('auto-layout drag does not show an insert indicator before order changes', async () => {
  const { store, input: canvas, childIds, first, second } = await rowWithSelectedLabel()

  canvas.move(298, 130)
  canvas.down()
  for (const x of [297, 295, 293]) canvas.move(x, 130)

  expect(store.state.layoutInsertIndicator).toBeNull()
  canvas.up()
  expect(childIds()).toEqual([first, second])
})
