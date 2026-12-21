import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { DEFAULT_SHAPE_FILL } from '@open-pencil/core/constants'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'

import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, propertyItems, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** Mounts the Design panel over a document with one selected rectangle, drawn with its default fill. */
async function panelWithRect(): Promise<{
  store: EditorStore
  id: string
  panel: MountedComponent
}> {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const rect = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    width: 120,
    height: 80,
    fills: [{ ...DEFAULT_SHAPE_FILL }]
  })
  store.select([rect.id])
  await panel.settle()
  return { store, id: rect.id, panel }
}

async function toggle(panel: MountedComponent, target: HTMLElement) {
  target.click()
  await panel.settle()
}

test('fill visibility supports repeat click and undo redo', async () => {
  const { store, id, panel } = await panelWithRect()
  const node = () => store.graph.getNode(id)
  const eye = () =>
    button(expectDefined(propertyItems(panel.root, 'fills')[0], 'fill row'), 'Toggle visibility')

  expect(node()?.fills[0]?.visible).toBe(true)
  await toggle(panel, eye())
  expect(node()?.fills[0]?.visible).toBe(false)
  await toggle(panel, eye())
  expect(node()?.fills[0]?.visible).toBe(true)

  store.undo.undo()
  expect(node()?.fills[0]?.visible).toBe(false)
  store.undo.redo()
  expect(node()?.fills[0]?.visible).toBe(true)
})

test('empty list sections expose semantic empty state', async () => {
  const { panel } = await panelWithRect()

  expect(section(panel.root, 'Fill').hasAttribute('data-empty')).toBe(false)
  for (const name of ['Stroke', 'Effects', 'Export']) {
    expect(section(panel.root, name).getAttribute('data-empty')).toBe('')
  }
})

test('stroke visibility supports repeat click and undo redo', async () => {
  const { store, id, panel } = await panelWithRect()
  const node = () => store.graph.getNode(id)

  await toggle(panel, button(section(panel.root, 'Stroke'), 'Add stroke'))
  expect(section(panel.root, 'Stroke').hasAttribute('data-empty')).toBe(false)
  const eye = () =>
    button(
      expectDefined(propertyItems(panel.root, 'strokes')[0], 'stroke row'),
      'Toggle visibility'
    )

  expect(node()?.strokes[0]?.visible).toBe(true)
  await toggle(panel, eye())
  expect(node()?.strokes[0]?.visible).toBe(false)
  await toggle(panel, eye())
  expect(node()?.strokes[0]?.visible).toBe(true)

  store.undo.undo()
  expect(node()?.strokes[0]?.visible).toBe(false)
  store.undo.redo()
  expect(node()?.strokes[0]?.visible).toBe(true)
})

test('multi-selection list add is one undo step', async () => {
  const { store, id, panel } = await panelWithRect()
  const other = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 240,
    width: 80,
    height: 80,
    fills: [{ ...DEFAULT_SHAPE_FILL }]
  })
  store.select([id, other.id])
  await panel.settle()
  const strokeCounts = () =>
    [id, other.id].map((nodeId) => store.graph.getNode(nodeId)?.strokes.length)

  await toggle(panel, button(section(panel.root, 'Stroke'), 'Add stroke'))
  expect(strokeCounts()).toEqual([1, 1])

  store.undo.undo()
  expect(strokeCounts()).toEqual([0, 0])
})

test('appearance visibility supports repeat click and undo redo in one step', async () => {
  const { store, id, panel } = await panelWithRect()
  const node = () => store.graph.getNode(id)
  const eye = () => button(section(panel.root, 'Appearance'), 'Toggle visibility')

  expect(node()?.visible).toBe(true)
  await toggle(panel, eye())
  expect(node()?.visible).toBe(false)
  await toggle(panel, eye())
  expect(node()?.visible).toBe(true)

  store.undo.undo()
  expect(node()?.visible).toBe(false)
  store.undo.undo()
  expect(node()?.visible).toBe(true)
})
