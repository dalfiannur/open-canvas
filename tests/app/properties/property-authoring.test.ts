import { afterAll, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'

import {
  buttonMatching,
  checkbox,
  fillAndEnter,
  popupEntryMatching,
  pressEscape,
  textbox
} from '#tests/helpers/components/authoring'
import { openPopup, settleFully } from '#tests/helpers/components/interact'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import {
  button,
  dialogNamed,
  groupNamed,
  layerHeader,
  section
} from '#tests/helpers/components/query'
/** One panel for the file: each test continues from the properties the one before left. */
let scene: Awaited<ReturnType<typeof panelWithScene>>

beforeAll(async () => {
  await installDom()
  scene = await panelWithScene()
})
afterAll(async () => {
  scene.panel.unmount()
  await uninstallDom()
})

/** A Button component with a Label text, nested in a Card component, and an instance of Card. */
async function panelWithScene() {
  const panel = await mountInStore(DesignPanel)
  const { store } = panel
  const pageId = store.state.currentPageId
  const button = store.graph.createNode('COMPONENT', pageId, { name: 'Button', width: 120 })
  const label = store.graph.createNode('TEXT', button.id, { name: 'Label', text: 'Button' })
  const card = store.graph.createNode('COMPONENT', pageId, { name: 'Card', y: 120, width: 200 })
  const action = store.graph.createInstance(button.id, card.id, { name: 'Action' })
  const cardInstance = store.graph.createInstance(card.id, pageId, { x: 300, y: 120 })
  if (!action || !cardInstance) throw new Error('Expected instances')
  return {
    panel,
    store,
    buttonId: button.id,
    labelId: label.id,
    cardId: card.id,
    cardInstanceId: cardInstance.id
  }
}

async function select(id: string) {
  scene.store.select([id])
  await scene.panel.settle()
}

/** A component's property definitions, as name, type, and default. */
function definitions(store: EditorStore, componentId: string) {
  const node = expectDefined(store.graph.getNode(componentId), 'component')
  return (node.componentPropertyDefinitions ?? []).map(({ name, type, defaultValue }) => ({
    name,
    type,
    defaultValue
  }))
}

/** The text a nested instance shows inside an instance. */
function nestedInstanceText(store: EditorStore, instanceId: string, nestedName: string) {
  const nested = store.graph.getChildren(instanceId).find((node) => node.name === nestedName)
  if (!nested) return null
  return store.graph.getChildren(nested.id).find((node) => node.type === 'TEXT')?.text ?? null
}

test('links a layer field to a new property from the layer header', async () => {
  const { panel, store, labelId, buttonId } = scene
  await select(labelId)
  await openPopup(panel, button(layerHeader(panel.root, 'Label'), 'Apply variable/property'))
  const picker = expectDefined(dialogNamed('Apply variable/property'), 'property picker')
  button(picker, 'Create property…').click()
  await settleFully(panel)

  button(expectDefined(groupNamed(panel.root, 'Content'), 'Content group'), 'Detach property')
  expect(definitions(store, buttonId)).toEqual([
    { name: 'Label', type: 'TEXT', defaultValue: 'Button' }
  ])
})

test('edits a property from its row and adds another from the section menu', async () => {
  const { panel, store, buttonId } = scene
  await select(buttonId)
  const properties = section(panel.root, 'Properties')
  await openPopup(panel, buttonMatching(properties, /^Label/))
  const name = textbox(expectDefined(dialogNamed('Label'), 'Label popover'), 'Name')
  await fillAndEnter(panel, name, 'Caption')
  // The popover is named after the property, so it follows the rename.
  const value = textbox(expectDefined(dialogNamed('Caption'), 'Caption popover'), 'Default value')
  await fillAndEnter(panel, value, 'Continue')
  await pressEscape(panel)

  await openPopup(panel, button(properties, 'Create property…'))
  popupEntryMatching('menuitem', /^Boolean$/).click()
  await settleFully(panel)

  expect(definitions(store, buttonId)).toEqual([
    { name: 'Caption', type: 'TEXT', defaultValue: 'Continue' },
    { name: 'Boolean', type: 'BOOLEAN', defaultValue: 'true' }
  ])
})

test('exposes a nested instance and sets its properties from the outer instance', async () => {
  const { panel, store, cardId, cardInstanceId } = scene
  await select(cardId)
  await openPopup(panel, button(section(panel.root, 'Properties'), 'Create property…'))
  popupEntryMatching('menuitem', /Nested instances/).click()
  await settleFully(panel)
  const nested = expectDefined(dialogNamed('Nested instances'), 'Nested instances popover')
  checkbox(nested, 'Action').click()
  await settleFully(panel)
  await pressEscape(panel)

  await select(cardInstanceId)
  const instance = section(panel.root, 'Component properties')
  button(instance, 'Action')
  await fillAndEnter(panel, textbox(instance, 'Caption'), 'Upgrade')
  expect(nestedInstanceText(store, cardInstanceId, 'Action')).toBe('Upgrade')
})
