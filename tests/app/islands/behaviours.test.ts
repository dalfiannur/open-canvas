import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { colorToHex } from '@open-pencil/scene-graph/color'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import { paint, solid } from '#tests/helpers/canvas/paints'
import { addBehaviour, bindValue, comboboxText } from '#tests/helpers/components/behaviour/panel'
import {
  allByRole,
  backgroundOf,
  byRole,
  byText,
  click,
  hover,
  island,
  islandGone,
  layerEndingIn,
  mouseDown,
  mouseUp,
  press,
  previewing,
  startPreview,
  typeInto
} from '#tests/helpers/components/island/islands'
import { createAccordion, createSwitch } from '#tests/helpers/components/island/scenes'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

const mounted: MountedComponent[] = []
afterEach(() => {
  for (const each of mounted.splice(0)) each.unmount()
})

/** Gives the selected Switch set its behaviour in the panel and leaves the panel, as the editor does for preview. */
async function addSwitchBehaviour(store: EditorStore) {
  const panel = await mountInStore(DesignPanel, {}, store)
  const section = await addBehaviour(panel, /Switch/)
  await bindValue(panel, 'Checked', 'State')
  expect(byText(section, 'Ready')).toBeDefined()
  panel.unmount()
}

async function previewed(store: EditorStore) {
  const preview = await startPreview(store)
  mounted.push(preview)
  return preview
}

test('a Switch behaviour flips in preview and leaves the document alone', async () => {
  const store = createEditorStore()
  const ids = createSwitch(store)
  await addSwitchBehaviour(store)

  const preview = await previewed(store)
  // The instance runs as Reka UI's Switch, drawn by the set's variants.
  const control = () => byRole(island(preview, ids.instanceId), 'switch')
  expect(control().getAttribute('aria-checked')).toBe('false')
  await click(preview, control())
  expect(control().getAttribute('aria-checked')).toBe('true')
  await press(preview, ' ')
  expect(control().getAttribute('aria-checked')).toBe('false')
  await click(preview, control())

  expect(store.graph.getNode(ids.instanceId)?.componentId).toBe(ids.offId)

  await press(preview, 'Escape')
  expect(previewing(store)).toBe(false)
})

test('a switch inside a frame, named after its variant, toggles both ways in preview', async () => {
  // Its layer path includes its name, which a variant switch used to rename to State=On.
  const store = createEditorStore()
  const ids = createSwitch(store, { nested: true })
  await addSwitchBehaviour(store)

  const preview = await previewed(store)
  const control = () => byRole(island(preview, ids.islandId), 'switch')
  for (const checked of ['true', 'false', 'true']) {
    await click(preview, control())
    expect(control().getAttribute('aria-checked')).toBe(checked)
  }
})

/**
 * A slider component at 20 of 0 to 100 in steps of 10, its range a slot inside its track's
 * slot, as Reka draws it and Figma keeps it, and an instance of it below.
 */
function createSlider(store: EditorStore): string {
  const graph = store.graph
  const pageId = store.state.currentPageId
  const slot = (propertyId: string) => [{ propertyId, field: 'SLOT_CONTENT' as const }]
  const slider = graph.createNode('COMPONENT', pageId, {
    name: 'Volume',
    x: 120,
    y: 120,
    width: 200,
    height: 20,
    componentPropertyDefinitions: ['Track', 'Range', 'Thumb'].map((name) => ({
      id: `${name.toLowerCase()}-slot`,
      name,
      type: 'SLOT' as const,
      defaultValue: ''
    }))
  })
  const track = graph.createNode('FRAME', slider.id, {
    name: 'Track',
    componentPropertyReferences: slot('track-slot'),
    y: 8,
    width: 200,
    height: 4,
    fills: [solid(0.8, 0.8, 0.85)]
  })
  graph.createNode('FRAME', track.id, {
    name: 'Range',
    componentPropertyReferences: slot('range-slot'),
    width: 40,
    height: 4,
    fills: [solid(0.2, 0.6, 1)]
  })
  graph.createNode('FRAME', slider.id, {
    name: 'Thumb',
    componentPropertyReferences: slot('thumb-slot'),
    x: 30,
    width: 20,
    height: 20,
    cornerRadius: 10,
    fills: [solid(1, 1, 1)]
  })
  store.setBehaviour(slider.id, {
    kind: 'slider',
    booleans: {},
    texts: {},
    numbers: { value: { min: 0, max: 100, step: 10, default: 20 } },
    parts: { track: 'track-slot', range: 'range-slot', thumb: 'thumb-slot' }
  })
  return expectDefined(graph.createInstance(slider.id, pageId, { x: 120, y: 260 }), 'slider').id
}

/** The share of its track a range fills, as the percentages Reka places it by say. */
function rangeShare(range: HTMLElement): number {
  return 100 - Number.parseFloat(range.style.left) - Number.parseFloat(range.style.right)
}

// In an instance the range is part of the track's content, and preview still has Reka place it.
test('a slider instance in preview moves the range inside its track', async () => {
  const store = createEditorStore()
  const instanceId = createSlider(store)
  const preview = await previewed(store)

  const root = island(preview, instanceId)
  const control = byRole(root, 'slider')
  const range = expectDefined(layerEndingIn(root, 'Range'), 'range')
  expect(control.getAttribute('aria-valuenow')).toBe('20')
  // A range that shows, so twice its share is a real change.
  const before = rangeShare(range)
  expect(before).toBeGreaterThan(0)
  await press(preview, 'ArrowRight', control)
  await press(preview, 'ArrowRight', control)
  expect(control.getAttribute('aria-valuenow')).toBe('40')
  // Twice the value, twice the range: Reka places it, the design's width no longer stands.
  expect(rangeShare(range)).toBeCloseTo(before * 2, 0)
  expect(range.style.width).toBe('')
})

// Tabs as the shadcn/ui kit draws them: triggers are instances of a Tab set that draws
// Selected On and Off and a disabled look.
test('tabs whose triggers are Tab instances show the chosen one and skip a disabled one', async () => {
  const store = createEditorStore()
  const graph = store.graph
  const pageId = store.state.currentPageId
  const slot = (propertyId: string) => [{ propertyId, field: 'SLOT_CONTENT' as const }]
  const tab = graph.createNode('COMPONENT_SET', pageId, {
    name: 'Tab',
    x: 120,
    y: 60,
    width: 300,
    height: 40,
    componentPropertyDefinitions: [
      {
        id: 'selected',
        name: 'Selected',
        type: 'VARIANT',
        defaultValue: 'Off',
        variantOptions: ['Off', 'On']
      },
      {
        id: 'state',
        name: 'State',
        type: 'VARIANT',
        defaultValue: 'Default',
        variantOptions: ['Default', 'Disabled']
      }
    ]
  })
  const variants = new Map<string, string>()
  for (const [index, [selected, state]] of [
    ['Off', 'Default'],
    ['On', 'Default'],
    ['Off', 'Disabled']
  ].entries()) {
    const name = `Selected=${selected}, State=${state}`
    const variant = graph.createNode('COMPONENT', tab.id, {
      name,
      x: 10 + index * 90,
      y: 8,
      width: 80,
      height: 24,
      fills: selected === 'On' ? [solid(0.2, 0.4, 1)] : [solid(0.85, 0.85, 0.9)],
      opacity: state === 'Disabled' ? 0.5 : 1,
      componentPropertyValues: { Selected: selected, State: state }
    })
    variants.set(name, variant.id)
  }
  store.setBehaviour(tab.id, {
    kind: 'tab',
    booleans: { value: { propertyId: 'selected', on: 'On', off: 'Off' } },
    texts: {},
    numbers: {},
    parts: {},
    states: { propertyId: 'state', rest: 'Default', disabled: 'Disabled' }
  })
  const tabs = graph.createNode('COMPONENT', pageId, {
    name: 'Settings',
    x: 120,
    y: 140,
    width: 260,
    height: 120
  })
  const list = graph.createNode('FRAME', tabs.id, {
    name: 'List',
    componentPropertyReferences: slot('list-slot'),
    width: 260,
    height: 24
  })
  const panels = graph.createNode('FRAME', tabs.id, {
    name: 'Panels',
    componentPropertyReferences: slot('panels-slot'),
    y: 30,
    width: 260,
    height: 80
  })
  for (const [index, [label, values]] of [
    ['Account', 'Selected=On, State=Default'],
    ['Password', 'Selected=Off, State=Default'],
    ['Billing', 'Selected=Off, State=Disabled']
  ].entries()) {
    const main = expectDefined(variants.get(values), values)
    graph.createInstance(main, list.id, { name: label, x: index * 86 })
    graph.createNode('FRAME', panels.id, {
      name: `${label} panel`,
      width: 260,
      height: 80,
      visible: index === 0
    })
  }
  store.setBehaviour(tabs.id, {
    kind: 'tabs',
    booleans: {},
    texts: {},
    numbers: {},
    parts: { list: 'list-slot', panels: 'panels-slot' }
  })
  const instance = expectDefined(graph.createInstance(tabs.id, pageId, { x: 120, y: 300 }), 'tabs')
  const preview = await previewed(store)

  const triggers = () => allByRole(island(preview, instance.id), 'tab')
  expect(triggers()).toHaveLength(3)
  const [account, password, billing] = [0, 1, 2].map(
    (index) => () => expectDefined(triggers()[index], `tab ${index}`)
  )
  const selected = (trigger: () => HTMLElement) => trigger().getAttribute('aria-selected')
  expect(selected(account)).toBe('true')
  const selectedFill = backgroundOf(account())
  const restFill = backgroundOf(password())
  expect(selectedFill).not.toBe(restFill)

  await click(preview, password())
  expect(selected(password)).toBe('true')
  // Each Tab instance now shows its Selected variant as the choice says.
  expect(backgroundOf(password())).toBe(selectedFill)
  expect(backgroundOf(account())).toBe(restFill)

  // Drawn disabled, Billing is a disabled trigger: clicking it changes nothing.
  expect(billing().hasAttribute('disabled')).toBe(true)
  await click(preview, billing())
  expect(selected(password)).toBe('true')
  expect(selected(billing)).toBe('false')
})

test('a Button behaviour maps its states and shows them in preview', async () => {
  const store = createEditorStore()
  const graph = store.graph
  const pageId = store.state.currentPageId
  const values = ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled']
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name: 'Button',
    x: 120,
    y: 120,
    width: 520,
    height: 80,
    componentPropertyDefinitions: [
      {
        id: 'interaction',
        name: 'Interaction',
        type: 'VARIANT',
        defaultValue: 'Default',
        variantOptions: values
      }
    ]
  })
  // Each state's fill is by its index, so the island's fill says which variant it shows.
  const color = (index: number) => ({ r: 0.2 + index * 0.15, g: 0.4, b: 0.9 - index * 0.15, a: 1 })
  const components = values.map((value, index) =>
    graph.createNode('COMPONENT', set.id, {
      name: `Interaction=${value}`,
      x: 20 + index * 100,
      y: 24,
      width: 80,
      height: 32,
      cornerRadius: 8,
      fills: [paint(color(index))],
      componentPropertyValues: { Interaction: value }
    })
  )
  const instance = expectDefined(
    graph.createInstance(expectDefined(components[0], 'default variant').id, pageId, {
      x: 120,
      y: 260
    }),
    'button instance'
  )
  store.select([set.id])

  const panel = await mountInStore(DesignPanel, {}, store)
  await addBehaviour(panel, /Button/)
  await bindValue(panel, 'States', 'Interaction')
  // Values named like states are mapped to them.
  expect(comboboxText(panel, 'Hover state')).toMatch(/Hover/)
  expect(comboboxText(panel, 'Pressed state')).toMatch(/Pressed/)
  expect(comboboxText(panel, 'Disabled state')).toMatch(/Disabled/)
  // Only a form control has an invalid state.
  expect(comboboxText(panel, 'Invalid state')).toBeUndefined()
  panel.unmount()

  const preview = await previewed(store)
  // Each state shows its variant's fill: the components are filled by index, as created above.
  const fill = (index: number) => colorToHex(color(index))
  const control = () => byRole(island(preview, instance.id), 'button')
  expect(backgroundOf(control())).toBe(fill(0))
  hover(control())
  await preview.settle()
  expect(backgroundOf(control())).toBe(fill(1))
  mouseDown(control())
  await preview.settle()
  expect(backgroundOf(control())).toBe(fill(2))
  mouseUp(control())
  await preview.settle()
  expect(backgroundOf(control())).toBe(fill(1))
  hover(null)
  await preview.settle()
  expect(backgroundOf(control())).toBe(fill(0))
  await press(preview, 'Escape')
  expect(previewing(store)).toBe(false)
})

test('a Text field takes typing in preview without triggering shortcuts', async () => {
  const store = createEditorStore()
  const graph = store.graph
  const pageId = store.state.currentPageId
  const component = graph.createNode('COMPONENT', pageId, {
    name: 'Field',
    x: 120,
    y: 120,
    width: 200,
    height: 36,
    cornerRadius: 6,
    fills: [solid(1, 1, 1)],
    componentPropertyDefinitions: [
      { id: 'value', name: 'Value', type: 'TEXT', defaultValue: 'Name' }
    ]
  })
  graph.createNode('TEXT', component.id, {
    name: 'Value',
    x: 10,
    y: 10,
    width: 180,
    height: 16,
    text: 'Name',
    componentPropertyReferences: [{ propertyId: 'value', field: 'TEXT' }]
  })
  store.setBehaviour(component.id, {
    kind: 'textField',
    booleans: {},
    texts: { value: { propertyId: 'value' } },
    numbers: {},
    parts: {}
  })
  const instance = expectDefined(
    graph.createInstance(component.id, pageId, { x: 120, y: 220 }),
    'field instance'
  )
  const preview = await previewed(store)

  // A real input: typing, the caret, and selection are the browser's.
  const input = () => expectDefined(island(preview, instance.id).querySelector('input'), 'input')
  expect(input().value).toBe('Name')
  await click(preview, input())
  input().setSelectionRange(input().value.length, input().value.length)
  // R, T, and V are tool shortcuts while editing.
  await typeInto(preview, input(), ' Vera T')
  input().setSelectionRange(0, 1)
  await typeInto(preview, input(), 'S')
  expect(input().value).toBe('Same Vera T')
  expect(store.state.activeTool).toBe('SELECT')
  // Leaving preview takes the islands down.
  store.togglePlay()
  await preview.settle()
  expect(islandGone(preview, instance.id)).toBe(true)
})

test('a rectangle made a Textarea gets its text layer from the panel and takes typing', async () => {
  const store = createEditorStore()
  const component = store.graph.createNode('COMPONENT', store.state.currentPageId, {
    name: 'Component',
    x: 120,
    y: 120,
    width: 220,
    height: 120,
    fills: [paint({ r: 0.85, g: 0.85, b: 0.85, a: 1 })]
  })
  store.select([component.id])

  const panel = await mountInStore(DesignPanel, {}, store)
  const section = await addBehaviour(panel, /Textarea/)
  expect(byRole(section, 'status').textContent?.trim()).toBe('Still needed: Text.')
  await press(panel, 'Enter', button(section, 'Add text layer'))
  expect(byText(section, 'Ready')).toBeDefined()
  panel.unmount()

  const instance = expectDefined(
    store.graph.createInstance(component.id, store.state.currentPageId, { x: 120, y: 300 }),
    'textarea instance'
  )
  const preview = await previewed(store)
  const field = () =>
    expectDefined(island(preview, instance.id).querySelector('textarea'), 'textarea')
  await click(preview, field())
  field().setSelectionRange(field().value.length, field().value.length)
  await typeInto(preview, field(), ' typed\nsecond line')
  expect(field().value).toBe('Text typed\nsecond line')
})

test('an accordion item’s header part is the heading its trigger opens the item from', async () => {
  const store = createEditorStore()
  const ids = createAccordion(store)
  const preview = await previewed(store)

  const faq = island(preview, ids.instanceId)
  // Each item's drawn header is its heading, holding the trigger itself.
  const headings = () => allByRole(faq, 'heading')
  expect(headings()).toHaveLength(2)
  const trigger = (index: number) => byRole(expectDefined(headings()[index], 'heading'), 'button')
  expect(trigger(0).getAttribute('aria-expanded')).toBe('false')
  await click(preview, trigger(0))
  expect(trigger(0).getAttribute('aria-expanded')).toBe('true')
  expect(trigger(1).getAttribute('aria-expanded')).toBe('false')
})
