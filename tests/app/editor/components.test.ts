import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { Fill } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { setActiveEditorStore } from '@/app/editor/active-store'
import { createEditorStore, type EditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const RED: Fill = {
  type: 'SOLID',
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  blendMode: 'NORMAL'
}

function pageChildren(store: EditorStore) {
  return store.graph.getChildren(store.state.currentPageId)
}

/** A rectangle on the page, selected and turned into a component, with the Design panel open. */
async function panelWithComponent() {
  const store = createEditorStore()
  setActiveEditorStore(store)
  const panel = await mountInStore(DesignPanel, {}, store)
  mounted = panel
  const rect = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 120,
    height: 80
  })
  store.select([rect.id])
  store.createComponentFromSelection()
  await panel.settle()
  return { panel, store }
}

function typeIcon(panel: MountedComponent, type: string) {
  return panel.root.querySelector(`[role="img"][aria-label="${type}"]`)
}

function createdInstance(store: EditorStore) {
  const component = expectDefined(
    pageChildren(store).find((node) => node.type === 'COMPONENT'),
    'component'
  )
  store.createInstanceFromComponent(component.id, 300, 100)
  const instance = expectDefined(
    pageChildren(store).find((node) => node.type === 'INSTANCE'),
    'instance'
  )
  return { component, instance }
}

test('creating a component from the selection turns the selected layer into one', async () => {
  const { store } = await panelWithComponent()
  const ids = [...store.state.selectedIds]
  expect(ids).toHaveLength(1)
  expect(store.graph.getNode(expectDefined(ids[0], 'selected id'))?.type).toBe('COMPONENT')
})

test('a component shows its type icon in the design panel', async () => {
  const { panel } = await panelWithComponent()
  expect(typeIcon(panel, 'COMPONENT')).not.toBeNull()
})

test('a component is a layer of the page and is listed in the layers', async () => {
  const { store } = await panelWithComponent()
  expect(pageChildren(store).map((node) => node.type)).toContain('COMPONENT')
  expect(store.layerTree.value.map((layer) => layer.node.type)).toContain('COMPONENT')
})

test('an instance is created from a component and points at it', async () => {
  const { store } = await panelWithComponent()
  const { component, instance } = createdInstance(store)
  expect(instance.componentId).toBe(component.id)
})

test('a selected instance shows its INSTANCE type with Go to main component and Detach', async () => {
  const { panel, store } = await panelWithComponent()
  const { instance } = createdInstance(store)
  store.select([instance.id])
  await panel.settle()

  expect(typeIcon(panel, 'INSTANCE')).not.toBeNull()
  expect(button(panel.root, 'Go to main component')).toBeDefined()
  expect(button(panel.root, 'Detach instance')).toBeDefined()
})

test('modifying a component propagates to its instance', async () => {
  const { store } = await panelWithComponent()
  const { component, instance } = createdInstance(store)
  expect(store.graph.getNode(instance.id)?.fills).not.toEqual([RED])

  store.updateNodeWithUndo(component.id, { fills: [RED] }, 'Change fill')
  store.flushComponentSync()

  expect(store.graph.getNode(component.id)?.fills).toEqual([RED])
  expect(store.graph.getNode(instance.id)?.fills).toEqual([RED])
})

test('detaching an instance converts it to a frame', async () => {
  const { store } = await panelWithComponent()
  const { instance } = createdInstance(store)
  store.select([instance.id])
  store.detachInstance()

  const [detachedId] = [...store.state.selectedIds]
  expect(store.graph.getNode(expectDefined(detachedId, 'detached id'))?.type).toBe('FRAME')
})
