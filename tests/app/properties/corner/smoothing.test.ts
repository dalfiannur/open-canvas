import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { enterNumberField } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, propertyField, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

async function panelWithFrames(count: number) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const ids = Array.from({ length: count }, (_, index) =>
    store.graph.createNode('FRAME', store.state.currentPageId, {
      x: index * 180,
      width: 120,
      height: 80
    })
  ).map((node) => node.id)
  store.select(ids)
  await panel.settle()
  return { store, ids, panel }
}

test('shows smoothing for corner-capable nodes and keeps it with independent radii', async () => {
  const { store, panel } = await panelWithFrames(1)
  expect(propertyField(panel.root, 'corner-smoothing')).toBeDefined()

  button(section(panel.root, 'Appearance'), 'Independent corner radii').click()
  await panel.settle()
  expect(panel.root.querySelector('[data-corner-grid]')).not.toBeNull()
  expect(propertyField(panel.root, 'corner-smoothing')).toBeDefined()

  const line = store.graph.createNode('LINE', store.state.currentPageId, { width: 120 })
  store.select([line.id])
  await panel.settle()
  expect(panel.root.querySelector('[data-property="corner-smoothing"]')).toBeNull()
})

test('updates normalized smoothing and undoes the committed edit', async () => {
  const { store, ids, panel } = await panelWithFrames(1)
  const id = expectDefined(ids[0], 'frame')
  store.updateNode(id, { cornerRadius: 24 })
  await panel.settle()

  await enterNumberField(panel, propertyField(panel.root, 'corner-smoothing'), '75')
  expect(store.graph.getNode(id)?.cornerSmoothing).toBe(0.75)

  store.undo.undo()
  expect(store.graph.getNode(id)?.cornerSmoothing).toBe(0)
})

test('restores mixed per-node values in one undo step', async () => {
  const { store, ids, panel } = await panelWithFrames(2)
  const [first, second] = ids.map((id) => expectDefined(id, 'frame'))
  store.updateNode(expectDefined(first), { cornerRadius: 20, cornerSmoothing: 0.2 })
  store.updateNode(expectDefined(second), { cornerRadius: 20, cornerSmoothing: 0.8 })
  await panel.settle()
  const smoothing = () => ids.map((id) => store.graph.getNode(id)?.cornerSmoothing)

  await enterNumberField(panel, propertyField(panel.root, 'corner-smoothing'), '60')
  expect(smoothing()).toEqual([0.6, 0.6])

  store.undo.undo()
  expect(smoothing()).toEqual([0.2, 0.8])
})
