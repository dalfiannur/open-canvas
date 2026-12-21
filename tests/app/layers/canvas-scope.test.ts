import { afterAll, beforeAll, expect, test } from 'bun:test'

import { createScopeTree } from '#tests/helpers/canvas/click-depth/scene'
import {
  clickLayer,
  layerRow,
  mountLayers,
  settleLayers,
  sizeLayersViewport
} from '#tests/helpers/components/layers'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

// Figma has no entered container: a layer picked in the layers panel leaves canvas clicks just as
// selecting it on the canvas does (scratch/pr-oracle/scope-outline.ts), so the panel enters what
// a canvas click on the layer would, and never a container that is open by itself.

let restoreViewport: () => void
beforeAll(() => {
  installDom()
  restoreViewport = sizeLayersViewport()
})
afterAll(async () => {
  restoreViewport()
  await uninstallDom()
})

test('a layer picked in the layers panel enters only what a canvas click on it would', async () => {
  const panel = await mountLayers()
  const { store } = panel
  const ids = createScopeTree(store.graph, store.state.currentPageId)
  // Both leaves are selected and cleared, so their layer rows are open.
  store.select([ids.a, ids.c])
  store.clearSelection()
  await settleLayers(panel)

  // C sits in a top-level frame, which a click looks into by itself: nothing is entered.
  const c = layerRow(panel.root, ids.c)
  if (!c) throw new Error('No row for C')
  await clickLayer(panel, c)
  expect(store.state.enteredContainerId).toBeNull()

  // A sits in a nested frame: that frame is entered, as a double-click on the canvas would.
  const a = layerRow(panel.root, ids.a)
  if (!a) throw new Error('No row for A')
  await clickLayer(panel, a)
  expect(store.state.enteredContainerId).toBe(ids.inner)
  panel.unmount()
})
