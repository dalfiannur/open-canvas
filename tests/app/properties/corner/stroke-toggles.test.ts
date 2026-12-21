import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { NodeType } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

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

/** Mounts the Design panel over `count` selected layers of `type`. */
async function panelWithLayers(type: NodeType, count = 1) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const ids = Array.from(
    { length: count },
    (_, index) =>
      store.graph.createNode(type, store.state.currentPageId, {
        x: index * 160,
        width: 120,
        height: 80
      }).id
  )
  store.select(ids)
  await panel.settle()
  return { store, ids, panel }
}

const spinbuttons = (root: ParentNode) => root.querySelectorAll('[role=spinbutton]').length

test('independent corners toggle shows per-corner inputs', async () => {
  const { store, ids, panel } = await panelWithLayers('FRAME')
  const id = expectDefined(ids[0], 'frame')
  expect(store.graph.getNode(id)?.type).toBe('FRAME')
  expect(store.graph.getNode(id)?.independentCorners).toBe(false)

  const toggle = () => button(section(panel.root, 'Appearance'), 'Independent corner radii')
  toggle().click()
  await panel.settle()

  expect(store.graph.getNode(id)?.independentCorners).toBe(true)
  const grid = panel.root.querySelector('[data-corner-grid]')
  expect(grid).not.toBeNull()
  expect(grid?.querySelectorAll('[role=spinbutton]').length).toBe(4)

  toggle().click()
  await panel.settle()
  expect(panel.root.querySelector('[data-corner-grid]')).toBeNull()
})

test('multi-selection independent corners toggle is one undo step', async () => {
  const { store, ids, panel } = await panelWithLayers('FRAME', 2)
  const states = () => ids.map((id) => store.graph.getNode(id)?.independentCorners)

  button(section(panel.root, 'Appearance'), 'Independent corner radii').click()
  await panel.settle()
  expect(states()).toEqual([true, true])

  store.undo.undo()
  expect(states()).toEqual([false, false])
})

test('stroke sides toggle shows per-side weight inputs', async () => {
  const { panel } = await panelWithLayers('FRAME')
  button(section(panel.root, 'Stroke'), 'Add stroke').click()
  await panel.settle()

  const toggle = () => propertyField(panel.root, 'stroke-sides')
  const before = spinbuttons(section(panel.root, 'Stroke'))

  toggle().click()
  await panel.settle()
  expect(spinbuttons(section(panel.root, 'Stroke'))).toBeGreaterThan(before)

  toggle().click()
  await panel.settle()
  expect(spinbuttons(section(panel.root, 'Stroke'))).toBe(before)
})

// Figma strokes each side apart only on rectangles, frames, components, and instances.
test('an ellipse strokes all its sides at one weight, with no sides toggle', async () => {
  const { store, ids, panel } = await panelWithLayers('ELLIPSE')
  expect(store.graph.getNode(expectDefined(ids[0], 'ellipse'))?.type).toBe('ELLIPSE')

  button(section(panel.root, 'Stroke'), 'Add stroke').click()
  await panel.settle()

  expect(propertyField(panel.root, 'stroke-weight')).toBeDefined()
  expect(panel.root.querySelector('[data-property="stroke-sides"]')).toBeNull()
})
