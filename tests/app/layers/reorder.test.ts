import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  dragLayer,
  layerNames,
  layerRow,
  mountLayers,
  settleLayers,
  sizeLayersViewport
} from '#tests/helpers/components/layers'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'

let restoreViewport: () => void
beforeAll(() => {
  installDom()
  restoreViewport = sizeLayersViewport()
})
afterAll(async () => {
  restoreViewport()
  await uninstallDom()
})

let panel: MountedComponent | undefined
afterEach(() => {
  panel?.unmount()
  panel = undefined
})

/** Drags the row of layer `sourceId` onto the row of `targetId`, as a mouse drops it at `at`. */
async function dragOnto(mounted: MountedComponent, sourceId: string, targetId: string, at: Vector) {
  const source = expectDefined(layerRow(mounted.root, sourceId), 'source row')
  const target = expectDefined(layerRow(mounted.root, targetId), 'target row')
  const drag = dragLayer(mounted, source)
  await drag.over(target, at)
  await drag.drop(target)
}

test('dragging layers reorders scene nodes', async () => {
  panel = await mountLayers()
  const { store } = panel
  const pageId = store.state.currentPageId
  const first = store.graph.createNode('RECTANGLE', pageId, { name: 'Layer A', x: 0, y: 0 })
  const second = store.graph.createNode('RECTANGLE', pageId, { name: 'Layer B', x: 120, y: 0 })
  const third = store.graph.createNode('RECTANGLE', pageId, { name: 'Layer C', x: 240, y: 0 })
  await settleLayers(panel)

  // The panel lists the front-most layer first: C, B, A. Dropping A above C brings it to the front.
  expect(layerNames(panel.root)).toEqual(['Layer C', 'Layer B', 'Layer A'])
  await dragOnto(panel, first.id, third.id, { x: 20, y: 2 })

  expect(store.graph.getNode(pageId)?.childIds).toEqual([second.id, third.id, first.id])
})

test('an auto layout lists and reorders its layers in flow order', async () => {
  panel = await mountLayers()
  const { store } = panel
  const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Flow row',
    layoutMode: 'HORIZONTAL',
    width: 400,
    height: 120
  })
  const [first, second, third] = ['Item A', 'Item B', 'Item C'].map(
    (name) => store.graph.createNode('RECTANGLE', frame.id, { name, width: 80, height: 80 }).id
  )
  // Selecting the first item expands the frame in the layers panel.
  store.select([first])
  await settleLayers(panel)

  // The rows follow the flow, A, B, C, as in Figma; dropping C above A puts it first in the flow.
  const mounted = panel
  const items = () => layerNames(mounted.root).filter((name) => name.startsWith('Item'))
  expect(items()).toEqual(['Item A', 'Item B', 'Item C'])
  await dragOnto(panel, third, first, { x: 20, y: 2 })

  expect(items()).toEqual(['Item C', 'Item A', 'Item B'])
  expect(store.graph.getNode(frame.id)?.childIds).toEqual([third, first, second])
})

test('dragging a layer into a container expands it and shows the child', async () => {
  panel = await mountLayers()
  const { store } = panel
  const pageId = store.state.currentPageId
  const frame = store.graph.createNode('FRAME', pageId, {
    name: 'Drop Frame',
    x: 0,
    y: 0,
    width: 200,
    height: 120
  })
  const rect = store.graph.createNode('RECTANGLE', pageId, {
    name: 'Child Candidate',
    x: 240,
    y: 0,
    width: 80,
    height: 80
  })
  await settleLayers(panel)

  await dragOnto(panel, rect.id, frame.id, { x: 70, y: 12 })

  expect(layerRow(panel.root, rect.id)).toBeDefined()
  expect(store.graph.getNode(frame.id)?.childIds).toEqual([rect.id])
})
