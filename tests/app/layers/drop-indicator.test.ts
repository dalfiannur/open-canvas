import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  dragLayer,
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

/** Drags the row of `sourceId` over the row of `targetId` at `at`; the drop position it shows. */
async function dropPositionShown(
  mounted: MountedComponent,
  sourceId: string,
  targetId: string,
  at: Vector
) {
  const source = expectDefined(layerRow(mounted.root, sourceId), 'source row')
  const target = expectDefined(layerRow(mounted.root, targetId), 'target row')
  const drag = dragLayer(mounted, source)
  await drag.over(target, at)
  const indicator = target.closest('[data-node-id]')?.querySelector('[data-slot="drop-indicator"]')
  const position = indicator?.getAttribute('data-drop-position')
  await drag.drop(target)
  return position
}

test('layer reorder exposes a visible drop indicator before dropping', async () => {
  panel = await mountLayers()
  const { store } = panel
  const pageId = store.state.currentPageId
  const first = store.graph.createNode('RECTANGLE', pageId, { name: 'Layer A' })
  store.graph.createNode('RECTANGLE', pageId, { name: 'Layer B' })
  const third = store.graph.createNode('RECTANGLE', pageId, { name: 'Layer C' })
  await settleLayers(panel)

  expect(await dropPositionShown(panel, third.id, first.id, { x: 80, y: 2 })).toBe('above')
})

test('layer child drop exposes a visible container highlight before dropping', async () => {
  panel = await mountLayers()
  const { store } = panel
  const pageId = store.state.currentPageId
  const frame = store.graph.createNode('FRAME', pageId, {
    name: 'Drop Frame',
    width: 200,
    height: 120
  })
  const rect = store.graph.createNode('RECTANGLE', pageId, { name: 'Child Candidate' })
  await settleLayers(panel)

  expect(await dropPositionShown(panel, rect.id, frame.id, { x: 80, y: 12 })).toBe('child')
})
