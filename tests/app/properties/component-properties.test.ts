import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'

import { chooseOption, openPopup } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { comboboxNamed, popupEntry, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** The Design panel over an instance of a card component with one property of each kind. */
async function panelWithInstance() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const pageId = store.state.currentPageId
  const iconA = store.graph.createNode('COMPONENT', pageId, { name: 'Icon A' })
  store.graph.createNode('RECTANGLE', iconA.id, { name: 'A shape' })
  const iconB = store.graph.createNode('COMPONENT', pageId, { name: 'Icon B' })
  store.graph.createNode('ELLIPSE', iconB.id, { name: 'B shape' })
  const componentSet = store.graph.createNode('COMPONENT_SET', pageId, {
    name: 'Card',
    componentPropertyDefinitions: [
      { id: '30:1', name: 'State', type: 'VARIANT', defaultValue: 'Default' },
      { id: '30:2', name: 'Label', type: 'TEXT', defaultValue: 'Default label' },
      { id: '30:3', name: 'Show badge', type: 'BOOLEAN', defaultValue: 'true' },
      { id: '30:4', name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: iconA.id }
    ]
  })
  const createVariant = (name: string, state: string, x: number) => {
    const component = store.graph.createNode('COMPONENT', componentSet.id, {
      name,
      x,
      width: 220,
      height: 100,
      componentPropertyValues: { State: state }
    })
    store.graph.createNode('TEXT', component.id, {
      name: 'Label',
      text: `${state} label`,
      componentPropertyReferences: [{ propertyId: '30:2', field: 'TEXT' }]
    })
    store.graph.createNode('FRAME', component.id, {
      name: 'Badge',
      componentPropertyReferences: [{ propertyId: '30:3', field: 'VISIBLE' }]
    })
    const icon = expectDefined(
      store.graph.createInstance(iconA.id, component.id, { name: 'Icon' }),
      'nested icon'
    )
    store.graph.updateNode(icon.id, {
      componentPropertyReferences: [{ propertyId: '30:4', field: 'INSTANCE_SWAP' }]
    })
    return component
  }
  const primary = createVariant('Default card', 'Default', 0)
  createVariant('Hover card', 'Hover', 260)
  const instance = expectDefined(
    store.graph.createInstance(primary.id, pageId, { x: 200, y: 300 }),
    'instance'
  )
  store.select([instance.id])
  await panel.settle()
  return { panel, store, instanceId: instance.id, componentId: primary.id }
}

function instanceState(store: EditorStore, id: string) {
  const instance = expectDefined(store.graph.getNode(id), 'instance')
  const children = store.graph.getChildren(id)
  return {
    componentId: instance.componentId,
    assignments: instance.componentPropertyAssignments,
    label: children.find((node) => node.name === 'Label')?.text,
    badgeVisible: children.find((node) => node.name === 'Badge')?.visible,
    iconName: children.find((node) => node.type === 'INSTANCE')?.name
  }
}

const properties = (panel: MountedComponent) => section(panel.root, 'Component properties')

function labelField(panel: MountedComponent): HTMLInputElement {
  const found = [...properties(panel).querySelectorAll<HTMLInputElement>('input')].find(
    (element) => element.getAttribute('aria-label') === 'Label'
  )
  if (!found) throw new Error('No Label text field')
  return found
}

function badgeSwitch(panel: MountedComponent): HTMLElement {
  const found = [...properties(panel).querySelectorAll<HTMLElement>('[role=switch]')].find(
    (element) => element.getAttribute('aria-label') === 'Show badge'
  )
  if (!found) throw new Error('No Show badge switch')
  return found
}

/** Types as `fill` does: the draft is replaced and the input hears it. */
async function fill(panel: MountedComponent, input: HTMLInputElement, text: string) {
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await panel.settle()
}

/** Types as `pressSequentially` does: one character at a time, after the draft. */
async function typeSequentially(panel: MountedComponent, input: HTMLInputElement, text: string) {
  input.focus()
  for (const character of text) {
    input.value += character
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await panel.settle()
  }
}

async function blur(panel: MountedComponent, input: HTMLInputElement) {
  input.blur()
  await panel.settle()
}

async function pressEnter(panel: MountedComponent, input: HTMLInputElement) {
  input.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true })
  )
  await panel.settle()
}

async function toggleBadge(panel: MountedComponent) {
  badgeSwitch(panel).click()
  await panel.settle()
}

test('updates text while typing and undoes a burst as one edit', async () => {
  const { panel, store, instanceId } = await panelWithInstance()
  const text = labelField(panel)
  await fill(panel, text, 'Live')
  expect(document.activeElement).toBe(text)
  expect(instanceState(store, instanceId)).toMatchObject({ label: 'Live' })
  await blur(panel, text)

  text.focus()
  await typeSequentially(panel, text, ' typing')
  expect(labelField(panel)).toBe(text)
  expect(document.activeElement).toBe(text)
  expect(instanceState(store, instanceId)).toMatchObject({ label: 'Live typing' })
  await pressEnter(panel, text)
  await blur(panel, text)
  store.undo.undo()
  await panel.settle()
  expect(instanceState(store, instanceId)).toMatchObject({ label: 'Live' })
  expect(labelField(panel).value).toBe('Live')
  store.undo.undo()
  await panel.settle()
  expect(instanceState(store, instanceId)).toMatchObject({ label: 'Default label' })
  expect(labelField(panel).value).toBe('Default label')
})

test('renders and applies all component property control types', async () => {
  const { panel, store, instanceId } = await panelWithInstance()
  const controls = () => properties(panel)
  expect(controls()).toBeDefined()
  expect(comboboxNamed(controls(), 'State')).toBeDefined()
  expect(labelField(panel)).toBeDefined()
  expect(badgeSwitch(panel)).toBeDefined()
  expect(comboboxNamed(controls(), 'Icon')).toBeDefined()

  const text = labelField(panel)
  await fill(panel, text, 'Custom label')
  await blur(panel, text)
  expect(instanceState(store, instanceId)).toMatchObject({ label: 'Custom label' })

  await toggleBadge(panel)
  expect(instanceState(store, instanceId)).toMatchObject({ badgeVisible: false })

  await openPopup(panel, comboboxNamed(controls(), 'Icon'))
  popupEntry('option', 'Icon B').click()
  await panel.settle()
  expect(instanceState(store, instanceId)).toMatchObject({ iconName: 'Icon B' })

  await chooseOption(panel, comboboxNamed(controls(), 'State'), 'Hover')
  expect(instanceState(store, instanceId)).toMatchObject({ label: 'Custom label' })
})

test('batches compatible mixed selection and undo', async () => {
  const { panel, store, instanceId, componentId } = await panelWithInstance()
  await toggleBadge(panel)
  expect(instanceState(store, instanceId)).toMatchObject({ badgeVisible: false })

  const second = expectDefined(
    store.graph.createInstance(componentId, store.state.currentPageId, { x: 500, y: 300 }),
    'second instance'
  )
  store.select([instanceId, second.id])
  await panel.settle()
  expect(badgeSwitch(panel).getAttribute('data-mixed')).toBe('true')
  await toggleBadge(panel)
  expect(instanceState(store, instanceId)).toMatchObject({ badgeVisible: true })
  expect(instanceState(store, second.id)).toMatchObject({ badgeVisible: true })

  store.undo.undo()
  await panel.settle()
  expect(instanceState(store, instanceId)).toMatchObject({ badgeVisible: false })
  expect(instanceState(store, second.id)).toMatchObject({ badgeVisible: true })

  const text = labelField(panel)
  const originalLabels = [
    instanceState(store, instanceId).label,
    instanceState(store, second.id).label
  ]
  await fill(panel, text, 'Shared text')
  expect(document.activeElement).toBe(text)
  expect(instanceState(store, instanceId)).toMatchObject({ label: 'Shared text' })
  expect(instanceState(store, second.id)).toMatchObject({ label: 'Shared text' })
  await blur(panel, text)
  store.undo.undo()
  await panel.settle()
  expect([instanceState(store, instanceId).label, instanceState(store, second.id).label]).toEqual(
    originalLabels
  )

  const rectangle = store.graph.createNode('RECTANGLE', store.state.currentPageId)
  store.select([instanceId, rectangle.id])
  await panel.settle()
  expect(panel.root.querySelector('section[aria-label="Component properties"]')).toBeNull()
})
