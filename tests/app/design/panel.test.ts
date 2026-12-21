import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'

import { mountCanvasInput } from '#tests/helpers/components/canvas-input'
import { maybeSection } from '#tests/helpers/components/design-panel'
import { chooseOption, openPopup, pressMouse } from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, comboboxNamed, propertyItems, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: { unmount(): void }[] = []
afterEach(() => {
  for (const component of mounted) component.unmount()
  mounted = []
})

/** The Design panel and the editor's input over one store, with a rectangle drawn and selected. */
async function panelWithRect() {
  const panel = await mountInStore(DesignPanel)
  const input = await mountCanvasInput(panel.store)
  mounted = [input, panel]
  const { store } = panel
  const id = store.createShape('RECTANGLE', 100, 100, 120, 80)
  store.select([id])
  await panel.settle()
  return { panel, input, store, id }
}

function node(store: EditorStore, id: string) {
  return expectDefined(store.graph.getNode(id), 'node')
}

async function click(panel: MountedComponent, target: Element) {
  pressMouse(target)
  await panel.settle()
}

const singlePanel = (panel: MountedComponent) =>
  expectDefined(
    panel.root.querySelector<HTMLElement>('[data-test-id="design-panel-single"]'),
    'single selection panel'
  )

const swatch = (panel: MountedComponent) =>
  expectDefined(
    section(panel.root, 'Fill').querySelector<HTMLElement>('[data-test-id="fill-picker-swatch"]'),
    'fill swatch'
  )

test('selecting a rectangle shows design panel with type and name', async () => {
  const { panel } = await panelWithRect()

  const design = singlePanel(panel)
  expect(design.querySelector('[role=img]')?.getAttribute('aria-label')).toBe('RECTANGLE')
  expect(design.querySelector('[role=heading]')?.textContent).toContain('Rectangle')
})

test('position section shows X, Y, rotation inputs', async () => {
  const { panel } = await panelWithRect()

  const inputs = section(panel.root, 'Position').querySelectorAll('[role=spinbutton]')
  expect(inputs.length).toBeGreaterThanOrEqual(3)
})

test('fill section appears with default fill', async () => {
  const { panel } = await panelWithRect()

  expect(section(panel.root, 'Fill')).toBeDefined()
  expect(propertyItems(panel.root, 'fills')).toHaveLength(1)
})

test('fill item shows color swatch and its row actions', async () => {
  const { panel } = await panelWithRect()

  expect(swatch(panel)).toBeDefined()
  const fillItem = expectDefined(propertyItems(panel.root, 'fills')[0], 'fill row')
  expect(button(fillItem, 'Remove fill')).toBeDefined()
  expect(fillItem.querySelector('[data-property="color-hex"]')).not.toBeNull()
})

test('clicking color area changes fill color', async () => {
  const { panel, store, id } = await panelWithRect()
  const before = node(store, id).fills[0]?.color
  await openPopup(panel, swatch(panel))

  const area = expectDefined(document.querySelector<HTMLElement>('.cursor-crosshair'), 'color area')
  // The page has no layout: the area is a 200 by 200 square at the origin.
  const bounds = { x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200 }
  area.getBoundingClientRect = () => ({ ...bounds, toJSON: () => bounds })
  area.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 1,
      isPrimary: true,
      clientX: bounds.width - 10,
      clientY: 10
    })
  )
  const changed = () => {
    const after = node(store, id).fills[0]?.color
    return before?.r !== after?.r || before?.g !== after?.g || before?.b !== after?.b
  }
  await until(panel, changed, 'the fill colour to change')
  expect(changed()).toBe(true)
})

test('adding a stroke creates stroke section item', async () => {
  const { panel, store, id } = await panelWithRect()
  await click(panel, button(section(panel.root, 'Stroke'), 'Add stroke'))

  const strokeItem = expectDefined(propertyItems(panel.root, 'strokes')[0], 'stroke row')
  expect(button(strokeItem, 'Remove stroke')).toBeDefined()
  expect(strokeItem.querySelector('[data-property="color-hex"]')).not.toBeNull()
  expect(node(store, id).strokes).toHaveLength(1)
})

test('adding an effect creates effect item', async () => {
  const { panel, store, id } = await panelWithRect()
  await click(panel, button(section(panel.root, 'Effects'), 'Add effect'))

  expect(propertyItems(panel.root, 'effects')).toHaveLength(1)
  expect(node(store, id).effects).toHaveLength(1)
})

test('effect settings expand semantically', async () => {
  const { panel } = await panelWithRect()
  await click(panel, button(section(panel.root, 'Effects'), 'Add effect'))

  const effectItem = expectDefined(propertyItems(panel.root, 'effects')[0], 'effect row')
  const expand = expectDefined(
    effectItem.querySelector<HTMLElement>('[data-property="effect-expand"]'),
    'expand button'
  )
  expect(expand.getAttribute('aria-expanded')).toBe('false')
  await click(panel, expand)
  expect(expand.getAttribute('aria-expanded')).toBe('true')
  expect(panel.root.querySelector('[data-slot="effect-settings"]')).not.toBeNull()
  expect(button(effectItem, 'Remove effect')).toBeDefined()
})

test('adding a second fill shows two fill items', async () => {
  const { panel, store, id } = await panelWithRect()
  await click(panel, button(section(panel.root, 'Fill'), 'Add fill'))

  expect(propertyItems(panel.root, 'fills')).toHaveLength(2)
  expect(node(store, id).fills).toHaveLength(2)
})

test('blend mode select updates the selected layer', async () => {
  const { panel, store, id } = await panelWithRect()
  const blend = comboboxNamed(section(panel.root, 'Appearance'), 'Blend mode')

  await chooseOption(panel, blend, 'Multiply')
  expect(node(store, id).blendMode).toBe('MULTIPLY')
})

test('multi-select blend mode change is one undo step', async () => {
  const { panel, store } = await panelWithRect()
  store.createShape('RECTANGLE', 300, 100, 60, 60)
  store.createShape('RECTANGLE', 400, 100, 60, 60)
  store.selectAll()
  await panel.settle()

  const ids = [...store.state.selectedIds]
  expect(ids.length).toBeGreaterThanOrEqual(2)
  const blendModes = () => ids.map((id) => node(store, id).blendMode)
  const previous = blendModes()

  await chooseOption(
    panel,
    comboboxNamed(section(panel.root, 'Appearance'), 'Blend mode'),
    'Multiply'
  )
  expect(blendModes()).toEqual(ids.map(() => 'MULTIPLY'))

  store.undo.undo()
  expect(blendModes()).toEqual(previous)
  store.undo.redo()
  expect(blendModes()).toEqual(ids.map(() => 'MULTIPLY'))
})

test('mask action toggles mask section and mask type control', async () => {
  const { panel, store, id } = await panelWithRect()
  const maskAction = () =>
    expectDefined(
      panel.root.querySelector<HTMLElement>('[data-test-id="selection-toggle-mask"]'),
      'mask action'
    )

  expect(maybeSection(panel.root, 'Mask')).toBeNull()
  await click(panel, maskAction())
  expect(node(store, id).isMask).toBe(true)
  const maskSection = expectDefined(maybeSection(panel.root, 'Mask'), 'mask section')

  await chooseOption(panel, comboboxNamed(maskSection, 'Mask type'), 'Luminance')
  expect(node(store, id).maskType).toBe('LUMINANCE')

  await click(panel, maskAction())
  expect(node(store, id).isMask).toBe(false)
  expect(maybeSection(panel.root, 'Mask')).toBeNull()
})

test('visibility toggle in appearance section works', async () => {
  const { panel, store, id } = await panelWithRect()
  const eye = () => button(section(panel.root, 'Appearance'), 'Toggle visibility')

  expect(node(store, id).visible).toBe(true)
  await click(panel, eye())
  expect(node(store, id).visible).toBe(false)
  await click(panel, eye())
  expect(node(store, id).visible).toBe(true)
})

test('fill stroke and effect visibility toggles update on repeated clicks and support undo redo', async () => {
  const { panel, store, id } = await panelWithRect()
  const lists = [
    { property: 'fills', add: null, visible: () => node(store, id).fills[0]?.visible },
    {
      property: 'strokes',
      add: ['Stroke', 'Add stroke'],
      visible: () => node(store, id).strokes[0]?.visible
    },
    {
      property: 'effects',
      add: ['Effects', 'Add effect'],
      visible: () => node(store, id).effects[0]?.visible
    }
  ] as const

  for (const { property, add, visible } of lists) {
    if (add) await click(panel, button(section(panel.root, add[0]), add[1]))
    const eye = () =>
      button(expectDefined(propertyItems(panel.root, property)[0], 'row'), 'Toggle visibility')
    expect(visible()).toBe(true)

    await click(panel, eye())
    expect(eye().getAttribute('aria-pressed')).toBe('false')
    expect(visible()).toBe(false)

    await click(panel, eye())
    expect(eye().getAttribute('aria-pressed')).toBe('true')
    expect(visible()).toBe(true)

    store.undo.undo()
    expect(visible()).toBe(false)
    store.undo.redo()
    expect(visible()).toBe(true)
  }
})

test('deselecting shows empty design panel', async () => {
  const { panel, input } = await panelWithRect()

  input.press('Escape')
  await panel.settle()
  expect(panel.root.querySelector('[data-test-id="design-panel-empty"]')).not.toBeNull()
  expect(panel.root.querySelector('[data-test-id="design-panel-single"]')).toBeNull()
})

test('multi-select shows mixed header and boolean operations', async () => {
  const { panel, store } = await panelWithRect()
  store.createShape('RECTANGLE', 300, 100, 60, 60)
  store.createShape('RECTANGLE', 400, 100, 60, 60)
  store.selectAll()
  await panel.settle()

  const multi = expectDefined(
    panel.root.querySelector<HTMLElement>('[data-test-id="design-panel-multi"]'),
    'multi selection panel'
  )
  expect(multi.querySelector('[role=heading]')?.textContent).toMatch(/selected/)

  const trigger = expectDefined(
    multi.querySelector<HTMLElement>('[data-test-id="boolean-operations-trigger"]'),
    'boolean operations trigger'
  )
  const tooltip = () =>
    [...document.querySelectorAll('[role=tooltip]')].filter((element) =>
      element.textContent?.includes('Boolean operations')
    )
  trigger.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  await until(panel, () => tooltip().length === 1, 'the tooltip')
  expect(tooltip()).toHaveLength(1)

  await openPopup(panel, trigger)
  expect(tooltip()).toHaveLength(0)
  for (const operation of [
    'booleanUnion',
    'booleanSubtract',
    'booleanIntersect',
    'booleanExclude',
    'flatten'
  ]) {
    expect(document.querySelector(`[data-test-id="boolean-operation-${operation}"]`)).not.toBeNull()
  }
})
