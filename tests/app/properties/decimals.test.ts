import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { createPanelDecimalsScene } from '#tests/helpers/canvas/panel-decimals/scene'
import { openNumberField, pressKey } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { propertyField, spinbutton } from '#tests/helpers/components/query'

// Figma desktop (2026-11-08) shows X, Y, W, H, rotation, padding, and gap to two decimals, both
// at rest and while a field is edited; the layer keeps its exact value.
beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** What a popover renders once it has opened; it is not there in the click's own tick. */
async function appears<T>(find: () => T | undefined): Promise<T> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const found = find()
    if (found !== undefined) return found
    await Bun.sleep(10)
  }
  throw new Error('The popover did not appear')
}

/** The Design panel over the fractional-values scene, with nothing selected. */
async function scene() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const ids = createPanelDecimalsScene(store.graph, store.state.currentPageId)
  const select = async (...selected: string[]) => {
    store.select(selected)
    await panel.settle()
  }
  const valueOf = (name: string) => spinbutton(panel.root, name).getAttribute('aria-valuenow')
  const binding = (id: string, field: string) => {
    const variableId = store.graph.getNode(id)?.boundVariables[field]
    const variable = variableId ? store.getVariable(variableId) : undefined
    return { variableId: variableId ?? null, values: variable?.valuesByMode ?? null }
  }
  return { panel, store, ids, select, valueOf, binding }
}

test('position and size fields show two decimals', async () => {
  const { panel, ids, select, valueOf } = await scene()
  await select(ids.measured)
  expect(valueOf('X Axis')).toBe('100.38')
  expect(valueOf('Width')).toBe('151.25')
  expect(valueOf('Height')).toBe('33.33')

  const input = await openNumberField(panel, propertyField(panel.root, 'width'))
  expect(input.value).toBe('151.25')
  pressKey(input, 'Escape')
  await panel.settle()

  await select(ids.turned)
  expect(valueOf('Rotation')).toMatch(/^-?30\.13$/)
})

test('a bound size shows its variable to two decimals, at rest and while edited', async () => {
  const { panel, ids, select, valueOf, binding } = await scene()
  await select(ids.bound)
  expect(valueOf('Width')).toBe('100.4')
  let input = await openNumberField(panel, propertyField(panel.root, 'width'))
  expect(input.value).toBe('100.4')
  pressKey(input, 'Escape')
  await panel.settle()

  // Enter without a change keeps the binding and the variable's exact value.
  const before = binding(ids.bound, 'width')
  input = await openNumberField(panel, propertyField(panel.root, 'width'))
  pressKey(input, 'Enter')
  await panel.settle()
  expect(binding(ids.bound, 'width')).toEqual(before)
  expect(before.variableId).not.toBeNull()
})

test('a field left as it began keeps the layer’s exact value', async () => {
  const { panel, store, ids, select } = await scene()
  await select(ids.measured)
  const input = await openNumberField(panel, propertyField(panel.root, 'height'))
  expect(input.value).toBe('33.33')
  pressKey(input, 'Enter')
  await panel.settle()
  expect(store.graph.getNode(ids.measured)?.height).toBe(33.333333)
})

test('padding and gap show two decimals', async () => {
  const { panel, ids, select } = await scene()
  await select(ids.padded)
  const value = (property: string) =>
    propertyField(panel.root, property).getAttribute('aria-valuenow')
  expect(value('paddingLeft')).toBe('10.5')
  expect(value('paddingTop')).toBe('3.33')
  expect(value('itemSpacing')).toBe('7.75')
})

test('a new variable is offered with the value it will hold', async () => {
  const { panel, store, ids, select } = await scene()
  await select(ids.padded)
  const apply = expectDefined(
    propertyField(panel.root, 'paddingLeft').querySelector<HTMLElement>(
      '[aria-label="Apply variable"]'
    ),
    'apply variable button'
  )
  apply.click()
  // The offer names the value the variable will hold, whatever its wording.
  const offer = await appears(() =>
    [...document.querySelectorAll<HTMLElement>('button')].find((element) =>
      /(^|\s)10\.5$/.test(element.textContent?.trim() ?? '')
    )
  )
  offer.click()
  await panel.settle()
  const name = expectDefined(
    document.querySelector<HTMLInputElement>('input[data-slot=createInput]'),
    'variable name input'
  )
  name.value = 'Padding/side'
  name.dispatchEvent(new Event('input', { bubbles: true }))
  await panel.settle()
  // Enter in a text field submits its form; happy-dom does not do that on a key press.
  expectDefined(name.form, 'create form').requestSubmit()
  await panel.settle()
  const variableId = store.graph.getNode(ids.padded)?.boundVariables.paddingLeft
  expect(variableId).toBeDefined()
  expect(
    store.graph.resolveNumberVariableForNode(ids.padded, expectDefined(variableId, 'variable'))
  ).toBe(10.5)
})

test('a multi-selection shows its shared size to two decimals', async () => {
  const { ids, select, valueOf } = await scene()
  await select(...ids.thirds)
  expect(valueOf('Width')).toBe('33.33')
})
