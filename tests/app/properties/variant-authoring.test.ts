import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'

import {
  buttonMatching,
  fillAndBlur,
  fillAndEnter,
  popupEntryMatching,
  pressEscape,
  textbox
} from '#tests/helpers/components/authoring'
import { chooseOption, openPopup, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, comboboxNamed, dialogNamed, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

async function panel() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  return panel
}

async function select(panel: MountedComponent, id: string) {
  panel.store.select([id])
  await panel.settle()
}

/** The names of the components in the set a component belongs to. */
function variantNames(store: EditorStore, componentId: string) {
  const setId = store.graph.getNode(componentId)?.parentId
  return setId ? store.graph.getChildren(setId).map((node) => node.name) : []
}

test('authors multiple variant dimensions and reports duplicate combinations', async () => {
  const mount = await panel()
  const { store } = mount
  const componentSet = store.graph.createNode('COMPONENT_SET', store.state.currentPageId, {
    name: 'Button',
    componentPropertyDefinitions: [
      {
        id: '50:1',
        name: 'Variant',
        type: 'VARIANT',
        defaultValue: 'Primary',
        variantOptions: ['Primary', 'Secondary']
      },
      {
        id: '50:2',
        name: 'Property 2',
        type: 'VARIANT',
        defaultValue: 'Small',
        variantOptions: ['Small', 'Large']
      }
    ]
  })
  store.graph.createNode('COMPONENT', componentSet.id, {
    name: 'Variant=Primary, Property 2=Small',
    componentPropertyValues: { Variant: 'Primary', 'Property 2': 'Small' }
  })
  const primaryLarge = store.graph.createNode('COMPONENT', componentSet.id, {
    name: 'Variant=Primary, Property 2=Large',
    x: 160,
    componentPropertyValues: { Variant: 'Primary', 'Property 2': 'Large' }
  })
  store.graph.createNode('COMPONENT', componentSet.id, {
    name: 'Variant=Secondary, Property 2=Small',
    y: 120,
    componentPropertyValues: { Variant: 'Secondary', 'Property 2': 'Small' }
  })
  await select(mount, componentSet.id)

  // The set's variant properties are rows of the Properties list; each opens to rename it.
  const properties = section(mount.root, 'Properties')
  async function renameProperty(from: string, to: string) {
    await openPopup(mount, buttonMatching(properties, new RegExp(`^${from}`)))
    const name = textbox(expectDefined(dialogNamed(from), `${from} popover`), 'Name')
    await fillAndEnter(mount, name, to)
    await pressEscape(mount)
  }
  await renameProperty('Variant', 'Type')
  await renameProperty('Property 2', 'Size')

  // The section's + adds a variant property named Property 1 with the value Default.
  await openPopup(mount, button(properties, 'Create property…'))
  popupEntryMatching('menuitem', /^Variant$/).click()
  await settleFully(mount)
  await renameProperty('Property 1', 'State')

  const definitions = store.graph.getNode(componentSet.id)?.componentPropertyDefinitions
  expect(definitions?.map((definition) => definition.name)).toEqual(['Type', 'Size', 'State'])

  await select(mount, primaryLarge.id)
  const variants = section(mount.root, 'Variants')
  expect(textbox(variants, 'Type').value).toBe('Primary')
  expect(textbox(variants, 'Size').value).toBe('Large')
  expect(textbox(variants, 'State').value).toBe('Default')
  await fillAndBlur(mount, textbox(variants, 'Size'), 'Small')
  expect(expectDefined(variants.querySelector('[role=alert]'), 'alert').textContent).toContain(
    'Duplicate variant values'
  )
  expect(textbox(variants, 'Size').value).toBe('Large')

  const node = expectDefined(store.graph.getNode(primaryLarge.id), 'variant')
  expect({
    name: node.name,
    values: node.componentPropertyValues,
    undoLabel: store.undo.undoLabel
  }).toEqual({
    name: 'Type=Primary, Size=Large, State=Default',
    values: { Type: 'Primary', Size: 'Large', State: 'Default' },
    undoLabel: 'Rename property'
  })

  await fillAndBlur(mount, textbox(variants, 'Size'), 'Medium')
  expect(variants.querySelector('[role=alert]')).toBeNull()
  expect(textbox(variants, 'Size').value).toBe('Medium')

  store.undo.undo()
  await mount.settle()
  expect(variants.querySelector('[role=alert]')).toBeNull()
  expect(textbox(variants, 'Size').value).toBe('Large')
})

test('adds a variant to a standalone component the way Figma does', async () => {
  const mount = await panel()
  const { store } = mount
  const chip = store.graph.createNode('COMPONENT', store.state.currentPageId, {
    name: 'Chip',
    x: 40,
    y: 40,
    width: 80,
    height: 32
  })
  await select(mount, chip.id)

  button(mount.root, 'Add variant').click()
  await mount.settle()

  await select(mount, expectDefined(store.graph.getNode(chip.id)?.parentId, 'component set'))
  const properties = section(mount.root, 'Properties')
  expect(buttonMatching(properties, /^Property 1/).textContent).toContain('Default, Variant2')
  expect(variantNames(store, chip.id)).toEqual(['Property 1=Default', 'Property 1=Variant2'])

  // A value variants use moves them to another value first.
  await openPopup(mount, buttonMatching(properties, /^Property 1/))
  const values = expectDefined(dialogNamed('Property 1'), 'values popover')
  await fillAndEnter(mount, textbox(values, 'Add value'), 'Hover')
  button(values, 'Remove Variant2').click()
  await mount.settle()
  await chooseOption(mount, comboboxNamed(values, 'Move variants with Variant2 to'), 'Hover')
  expect(variantNames(store, chip.id)).toEqual(['Property 1=Default', 'Property 1=Hover'])
})
