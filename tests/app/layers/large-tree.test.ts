import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import {
  clickLayer,
  layerRows,
  mountLayers,
  selectedRows,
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

test('layer tree supports range and additive selection', async () => {
  panel = await mountLayers()
  const { store } = panel
  for (let index = 1; index <= 8; index++) {
    store.graph.createNode('RECTANGLE', store.state.currentPageId, { name: `Layer ${index}` })
  }
  await settleLayers(panel)

  const mounted = panel
  const row = (name: string) =>
    expectDefined(
      layerRows(mounted.root).find((candidate) => candidate.textContent.includes(name)),
      name
    )
  await clickLayer(panel, row('Layer 2'))
  await clickLayer(panel, row('Layer 5'), { shiftKey: true })

  expect(selectedRows(panel.root)).toHaveLength(4)
  expect(row('Layer 2').hasAttribute('data-selected')).toBe(true)
  expect(row('Layer 5').hasAttribute('data-selected')).toBe(true)

  await clickLayer(panel, row('Layer 7'), { metaKey: true })

  expect(selectedRows(panel.root)).toHaveLength(5)
  expect(row('Layer 7').hasAttribute('data-selected')).toBe(true)
})
