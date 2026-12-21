import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, propertyItems } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

test('a fill’s colour binding stays with it when a fill above it is removed', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const collection = store.graph.createCollection('Theme')
  const solid = (r: number, g: number, b: number) => ({
    type: 'SOLID' as const,
    color: { r, g, b, a: 1 },
    opacity: 1,
    visible: true
  })
  const red = store.graph.createVariable('Red', 'COLOR', collection.id, solid(1, 0, 0).color)
  const blue = store.graph.createVariable('Blue', 'COLOR', collection.id, solid(0, 0, 1).color)
  const id = store.createShape('RECTANGLE', 100, 100, 180, 120)
  store.updateNode(id, { fills: [solid(1, 0, 0), solid(0, 1, 0), solid(0, 0, 1)] })
  store.graph.bindVariable(id, 'fills/0/color', red.id)
  store.graph.bindVariable(id, 'fills/2/color', blue.id)
  store.select([id])
  await panel.settle()
  const bindings = () => store.graph.getNode(id)?.boundVariables
  const fillCount = () => store.graph.getNode(id)?.fills.length

  button(expectDefined(propertyItems(panel.root, 'fills')[1], 'second fill'), 'Remove fill').click()
  await panel.settle()
  expect(fillCount()).toBe(2)
  expect(bindings()).toEqual({ 'fills/0/color': red.id, 'fills/1/color': blue.id })

  store.undo.undo()
  await panel.settle()
  expect(fillCount()).toBe(3)
  expect(bindings()).toEqual({ 'fills/0/color': red.id, 'fills/2/color': blue.id })
})
