import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { DEFAULT_SHAPE_FILL } from '@open-pencil/core/constants'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'

import { pressKey, pressMouse, typeIntoInput, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, propertyField, propertyItems, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** Mounts the Design panel over a document with one selected rectangle, drawn with its default fill. */
async function panelWithRect(
  at: Partial<Vector> = {}
): Promise<{ store: EditorStore; id: string; panel: MountedComponent }> {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const rect = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    ...at,
    width: 80,
    height: 80,
    fills: [{ ...DEFAULT_SHAPE_FILL }]
  })
  store.select([rect.id])
  await panel.settle()
  return { store, id: rect.id, panel }
}

/** Lets a popover or a menu that opened on a click mount and place itself. */
async function settleOverlays(panel: MountedComponent) {
  await panel.settle()
  await wait(0)
  await panel.settle()
}

async function click(panel: MountedComponent, target: Element) {
  pressMouse(target)
  await settleOverlays(panel)
}

/** The open variable list, or the colour picker, which render outside the panel. */
function dialog(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find(
    (element) => element.getAttribute('aria-label') === name
  )
  if (!found) throw new Error(`No dialog named "${name}"`)
  return found
}

/** A button of the open picker whose label matches `label`. */
function pickerButton(label: string | RegExp): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
    (element) => {
      const text = element.textContent?.trim() ?? ''
      return typeof label === 'string' ? text === label : label.test(text)
    }
  )
  if (!found) throw new Error(`No picker button named "${String(label)}"`)
  return found
}

/** Names a new variable in the open list's create form and submits it, as typing and Enter do. */
async function createVariableFrom(panel: MountedComponent, option: string | RegExp, name: string) {
  await click(panel, pickerButton(option))
  const input = document.querySelector<HTMLInputElement>('input[placeholder="Variable name"]')
  typeIntoInput(expectDefined(input, 'variable name input'), name)
  await panel.settle()
  await click(panel, pickerButton('Create'))
}

/** Begins editing a number field the way a click does: a press and release with no movement. */
async function openEditor(panel: MountedComponent, field: HTMLElement) {
  field.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 40, pointerId: 1 })
  )
  field.dispatchEvent(
    new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: 40, pointerId: 1 })
  )
  await panel.settle()
  await panel.settle()
  return expectDefined(field.querySelector('input'), 'number field input')
}

async function commit(panel: MountedComponent, input: HTMLInputElement, text: string) {
  typeIntoInput(input, text)
  pressKey(input, 'Enter')
  await panel.settle()
}

test('property sections are always expanded (no collapse on title click)', async () => {
  const { panel } = await panelWithRect()
  const appearance = section(panel.root, 'Appearance')
  const blendMode = () => appearance.querySelector('[role="combobox"][aria-label="Blend mode"]')
  expect(blendMode()).not.toBeNull()

  // Section titles are static (Figma-like): clicking must not collapse.
  const title = expectDefined(
    [...appearance.querySelectorAll<HTMLElement>('[role="heading"]')].find(
      (heading) => heading.textContent?.trim() === 'Appearance'
    ),
    'section title'
  )
  await click(panel, title)
  expect(appearance.getAttribute('data-state')).toBe('open')
  expect(blendMode()).not.toBeNull()
})

test('NumberField drag changes X position', async () => {
  const { store, id, panel } = await panelWithRect({ x: 100, y: 100 })
  const x = () => store.graph.getNode(id)?.x
  expect(x()).toBe(100)

  const field = propertyField(panel.root, 'x')
  const pointer = (type: string, clientX: number) =>
    field.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, clientX, pointerId: 1 })
    )
  pointer('pointerdown', 20)
  for (let step = 1; step <= 10; step++) pointer('pointermove', 20 + step * 5)
  pointer('pointerup', 70)
  await panel.settle()

  expect(x()).toBe(150)
  store.undo.undo()
  expect(x()).toBe(100)
})

test('corner radius uniform sets cornerRadius', async () => {
  const { store, id, panel } = await panelWithRect()
  const input = await openEditor(panel, propertyField(panel.root, 'cornerRadius'))
  expect(input.getAttribute('aria-label')).toBe('Radius')

  await commit(panel, input, '12')
  expect(store.graph.getNode(id)?.cornerRadius).toBe(12)
})

test('independent corners toggle shows four corner inputs', async () => {
  const { store, id, panel } = await panelWithRect()
  const corners = ['topLeftRadius', 'topRightRadius', 'bottomRightRadius', 'bottomLeftRadius']
  for (const corner of corners) {
    expect(panel.root.querySelector(`[data-property="${corner}"]`)).toBeNull()
  }

  await click(panel, button(section(panel.root, 'Appearance'), 'Independent corner radii'))
  for (const corner of corners) expect(propertyField(panel.root, corner).isConnected).toBe(true)
  expect(panel.root.querySelector('[data-property="cornerRadius"]')).toBeNull()

  const input = await openEditor(panel, propertyField(panel.root, 'topRightRadius'))
  await commit(panel, input, '8')
  expect(store.graph.getNode(id)).toMatchObject({ topRightRadius: 8, topLeftRadius: 0 })
})

test('fill gradient switch changes fill type', async () => {
  const { store, id, panel } = await panelWithRect()
  const fillItem = expectDefined(propertyItems(panel.root, 'fills')[0], 'fill row')
  const swatch = expectDefined(
    fillItem.querySelector('[data-test-id="fill-picker-swatch"]'),
    'fill swatch'
  )
  expect(store.graph.getNode(id)?.fills[0]?.type).toBe('SOLID')
  await click(panel, swatch)

  const gradientTab = expectDefined(
    document.querySelector('[data-test-id="fill-picker-tab-gradient"]'),
    'gradient tab'
  )
  await click(panel, gradientTab)

  expect(store.graph.getNode(id)?.fills[0]?.type).toBe('GRADIENT_LINEAR')
  await click(panel, swatch)
})

test('variable bind badge appears on fill', async () => {
  const { store, id, panel } = await panelWithRect()
  const collection = store.graph.createCollection('Colors')
  const variable = store.graph.createVariable('brand-red', 'COLOR', collection.id, {
    r: 1,
    g: 0,
    b: 0,
    a: 1
  })
  const fillItem = () => expectDefined(propertyItems(panel.root, 'fills')[0], 'fill row')
  expect(fillItem().textContent).not.toContain('brand-red')

  store.graph.bindVariable(id, 'fills/0/color', variable.id)
  store.state.sceneVersion++
  await panel.settle()

  expect(fillItem().textContent).toContain('brand-red')
})

test('fill color can bind an existing variable', async () => {
  const { store, id, panel } = await panelWithRect()
  const collection = store.graph.createCollection('Colors')
  const variable = store.graph.createVariable('test-brand-red', 'COLOR', collection.id, {
    r: 1,
    g: 0,
    b: 0,
    a: 1
  })
  store.state.sceneVersion++
  await panel.settle()
  const node = () => store.graph.getNode(id)
  const fillItem = () => expectDefined(propertyItems(panel.root, 'fills')[0], 'fill row')
  const swatch = () =>
    expectDefined(fillItem().querySelector('[data-test-id="fill-picker-swatch"]'), 'fill swatch')

  await click(panel, button(fillItem(), 'Apply variable'))
  const option = [
    ...dialog('Apply variable').querySelectorAll<HTMLElement>('[role="option"]')
  ].find((element) => element.textContent?.includes('test-brand-red'))
  await click(panel, expectDefined(option, 'variable option'))

  expect(fillItem().textContent).toContain('test-brand-red')
  expect(node()?.boundVariables['fills/0/color']).toBe(variable.id)
  expect(swatch().querySelector('[data-slot="swatch"] > span')?.getAttribute('style')).toContain(
    'rgb(255, 0, 0)'
  )

  await click(panel, swatch())
  const red = expectDefined(
    document.querySelector<HTMLElement>('[role="spinbutton"][aria-label="Red"]'),
    'red channel'
  )
  expect(red.getAttribute('aria-valuenow')).toBe('255')
  await commit(panel, await openEditor(panel, red), '0')
  await click(panel, swatch())
  expect(document.querySelector('[data-picker-content]')).toBeNull()

  expect(fillItem().textContent).not.toContain('test-brand-red')
  expect(store.undo.undoLabel).toBe('Change fill color')
  expect(node()?.boundVariables['fills/0/color']).toBeUndefined()

  store.undo.undo()
  await panel.settle()
  expect(store.undo.undoLabel).toBe('Bind variable')
  expect(node()?.boundVariables['fills/0/color']).toBe(variable.id)
  expect(fillItem().textContent).toContain('test-brand-red')
})

// Figma desktop 126: a colour picked for a bound fill detaches it, Escape closes the picker and keeps
// the colour, and one undo puts the binding back.
test('bound fill picker opens non-destructively, and Escape keeps a detaching color edit', async () => {
  const { store, id, panel } = await panelWithRect()
  const collection = store.graph.createCollection('Colors')
  const variable = store.graph.createVariable('rollback-brand', 'COLOR', collection.id, {
    r: 1,
    g: 0,
    b: 0,
    a: 1
  })
  store.graph.bindVariable(id, 'fills/0/color', variable.id)
  store.state.sceneVersion++
  await panel.settle()
  const boundPaint = () => {
    const node = expectDefined(store.graph.getNode(id), 'selected layer')
    const paint = expectDefined(node.fills[0], 'first fill')
    return { color: paint.color, binding: node.boundVariables['fills/0/color'] }
  }
  const before = boundPaint()
  expect(before.binding).toBe(variable.id)
  const fillItem = () => expectDefined(propertyItems(panel.root, 'fills')[0], 'fill row')

  await click(
    panel,
    expectDefined(fillItem().querySelector('[data-test-id="fill-picker-swatch"]'), 'fill swatch')
  )
  expect(fillItem().textContent).toContain('rollback-brand')
  expect(boundPaint()).toEqual(before)

  // Happy-dom has no layout: the colour area is given a box, and a press near its top right picks.
  const area = expectDefined(
    document.querySelector<HTMLElement>('[data-picker-content] .cursor-crosshair'),
    'color area'
  )
  area.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200)
  area.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 192,
      clientY: 8,
      pointerId: 1
    })
  )
  area.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      clientX: 192,
      clientY: 8,
      pointerId: 1
    })
  )
  await settleOverlays(panel)
  const edited = boundPaint()
  expect(edited.binding).toBeUndefined()
  expect(edited.color).not.toEqual(before.color)

  pressKey(expectDefined(document.querySelector('[data-picker-content]'), 'picker'), 'Escape')
  await settleOverlays(panel)
  expect(document.querySelector('[data-picker-content]')).toBeNull()
  expect(boundPaint()).toEqual(edited)

  store.undo.undo()
  await panel.settle()
  expect(boundPaint()).toEqual(before)
  expect(fillItem().textContent).toContain('rollback-brand')
})

test('fill color can create and bind a variable', async () => {
  const { store, id, panel } = await panelWithRect()
  const fillItem = () => expectDefined(propertyItems(panel.root, 'fills')[0], 'fill row')

  await click(panel, button(fillItem(), 'Apply variable'))
  await createVariableFrom(panel, /^Create color variable from #?[0-9A-F]{6}$/, 'Surface/default')

  expect(fillItem().textContent).toContain('Surface/default')
  const variableId = store.graph.getNode(id)?.boundVariables['fills/0/color']
  expect(variableId ? store.graph.variables.get(variableId)?.name : null).toBe('Surface/default')
})

test('width can create, bind, and detach a number variable', async () => {
  const { store, id, panel } = await panelWithRect()
  const widthField = () => propertyField(panel.root, 'width')

  await click(panel, button(widthField(), 'Apply variable'))
  await createVariableFrom(panel, 'Create number variable from 80', 'Card/width')

  expect(widthField().hasAttribute('data-bound')).toBe(true)
  const variableId = store.graph.getNode(id)?.boundVariables.width
  expect(variableId ? store.graph.variables.get(variableId)?.name : null).toBe('Card/width')

  const input = await openEditor(panel, widthField())
  await commit(panel, input, '120')

  expect(widthField().hasAttribute('data-bound')).toBe(false)
  const node = store.graph.getNode(id)
  expect({ width: node?.width, binding: node?.boundVariables.width ?? null }).toEqual({
    width: 120,
    binding: null
  })
})

test('bound NumberField detach edit is one undo step', async () => {
  const { store, id, panel } = await panelWithRect()
  const field = () => propertyField(panel.root, 'cornerRadius')

  await click(panel, button(field(), 'Apply variable'))
  await createVariableFrom(panel, 'Create number variable from 0', 'Radius/default')
  expect(field().hasAttribute('data-bound')).toBe(true)

  const readState = () => {
    const node = store.graph.getNode(id)
    const variableId = node?.boundVariables.cornerRadius
    return {
      radius: node?.cornerRadius,
      binding: variableId ? store.graph.variables.get(variableId)?.name : null
    }
  }

  // Leaving the field untouched changes nothing.
  const input = await openEditor(panel, field())
  input.blur()
  await panel.settle()
  expect(readState()).toEqual({ radius: 0, binding: 'Radius/default' })
  store.undo.undo()
  await panel.settle()
  expect(readState()).toEqual({ radius: 0, binding: null })
  store.undo.redo()
  await panel.settle()
  expect(readState()).toEqual({ radius: 0, binding: 'Radius/default' })

  // Escape closes the variable list and leaves the binding.
  await click(panel, button(field(), 'Apply variable'))
  const search = expectDefined(
    dialog('Apply variable').querySelector<HTMLInputElement>('input[aria-label="Search…"]'),
    'variable search'
  )
  pressKey(search, 'Escape')
  await settleOverlays(panel)
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(readState()).toEqual({ radius: 0, binding: 'Radius/default' })

  // Escape out of a typed value puts the bound value back.
  typeIntoInput(await openEditor(panel, field()), '12')
  pressKey(expectDefined(field().querySelector('input'), 'field input'), 'Escape')
  await panel.settle()
  expect(readState()).toEqual({ radius: 0, binding: 'Radius/default' })

  // A committed value detaches the variable in the same undo step.
  await commit(panel, await openEditor(panel, field()), '24')
  expect(readState()).toEqual({ radius: 24, binding: null })
  store.undo.undo()
  await panel.settle()
  expect(readState()).toEqual({ radius: 0, binding: 'Radius/default' })
})

test('alignment buttons align nodes to same X', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const ids = [50, 250].map(
    (x) =>
      store.graph.createNode('RECTANGLE', store.state.currentPageId, {
        x,
        y: 200,
        width: 60,
        height: 60,
        fills: [{ ...DEFAULT_SHAPE_FILL }]
      }).id
  )
  store.select(ids)
  await panel.settle()
  const xs = () => ids.map((id) => store.graph.getNode(id)?.x)
  expect(xs()).toEqual([50, 250])

  await click(panel, button(section(panel.root, 'Position'), 'Align left'))

  expect(xs()).toEqual([50, 50])
  store.undo.undo()
  expect(xs()).toEqual([50, 250])
})

test('flip horizontal sets flipX', async () => {
  const { store, id, panel } = await panelWithRect()
  expect(store.graph.getNode(id)?.flipX).toBeFalsy()

  await click(panel, button(section(panel.root, 'Position'), 'Flip horizontal'))

  expect(store.graph.getNode(id)?.flipX).toBe(true)
})

test('clip content checkbox toggles clipsContent', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 200,
    height: 200
  })
  store.select([frame.id])
  await panel.settle()

  const checkbox = () =>
    panel.root.querySelector<HTMLInputElement>('[data-test-id="clip-content-checkbox"]')
  await click(panel, button(panel.root, 'Add auto layout'))
  expect(store.graph.getNode(frame.id)?.layoutMode).not.toBe('NONE')

  const initialValue = store.graph.getNode(frame.id)?.clipsContent
  await click(panel, expectDefined(checkbox(), 'clip content checkbox'))

  expect(store.graph.getNode(frame.id)?.clipsContent).toBe(!initialValue)
  await click(panel, expectDefined(checkbox(), 'clip content checkbox'))
  expect(store.graph.getNode(frame.id)?.clipsContent).toBe(initialValue)
})
