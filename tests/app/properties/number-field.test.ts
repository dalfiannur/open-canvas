import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { DEFAULT_SHAPE_FILL } from '@open-pencil/core/constants'
import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { createBoundSizeScene } from '#tests/helpers/canvas/bound-size/scene'
import {
  blurInput,
  openNumberField,
  pressKey,
  typeIntoInput
} from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { propertyField, spinbutton } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** The Design panel over a document of rectangles drawn at the given x, the first selected. */
async function panelWithRects(...xs: number[]) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const ids = xs.map(
    (x) =>
      store.graph.createNode('RECTANGLE', store.state.currentPageId, {
        x,
        y: 100,
        width: 80,
        height: 80,
        fills: [{ ...DEFAULT_SHAPE_FILL }]
      }).id
  )
  store.select(ids)
  await panel.settle()
  return { panel, store, ids }
}

function xOf(store: MountedComponent['store'], id: string): number | undefined {
  return store.graph.getNode(id)?.x
}

test('NumberField commits arithmetic and relative expressions', async () => {
  const {
    panel,
    store,
    ids: [id]
  } = await panelWithRects(120)
  const rect = expectDefined(id, 'rect')
  const before = Number(propertyField(panel.root, 'x').getAttribute('aria-valuenow'))
  expect(before).toBe(120)

  let input = await openNumberField(panel, propertyField(panel.root, 'x'))
  const field = propertyField(panel.root, 'x')
  expect(field.hasAttribute('role')).toBe(false)
  expect(input.getAttribute('role')).toBe('spinbutton')
  expect(input.getAttribute('aria-label')).toBe('X Axis')
  expect(field.querySelectorAll('[role=spinbutton]')).toHaveLength(1)
  typeIntoInput(input, '*2')
  await panel.settle()
  pressKey(input, 'Enter')
  await panel.settle()
  expect(xOf(store, rect)).toBe(before * 2)

  input = await openNumberField(panel, propertyField(panel.root, 'x'))
  // The caret moves to the end of the draft, and the text typed there is appended to it.
  pressKey(input, 'ArrowRight')
  await panel.settle()
  typeIntoInput(input, `${input.value}+10`)
  await panel.settle()
  pressKey(input, 'Enter')
  await panel.settle()
  expect(xOf(store, rect)).toBe(before * 2 + 10)
  expect(propertyField(panel.root, 'x').getAttribute('aria-valuenow')).toBe(String(before * 2 + 10))
})

test('NumberField reads a leading minus as the sign of the number', async () => {
  const {
    panel,
    store,
    ids: [id]
  } = await panelWithRects(120)
  const rect = expectDefined(id, 'rect')
  for (const typed of ['-18', '-20']) {
    const input = await openNumberField(panel, propertyField(panel.root, 'x'))
    typeIntoInput(input, typed)
    await panel.settle()
    pressKey(input, 'Enter')
    await panel.settle()
    expect(xOf(store, rect)).toBe(Number(typed))
  }

  // Stepping and leaving a negative value keep it as it reads.
  const input = await openNumberField(panel, propertyField(panel.root, 'x'))
  pressKey(input, 'ArrowUp')
  await panel.settle()
  pressKey(input, 'Enter')
  await panel.settle()
  expect(xOf(store, rect)).toBe(-19)
})

test('NumberField invalid input and Escape restore the previous value', async () => {
  const {
    panel,
    store,
    ids: [id]
  } = await panelWithRects(120.375)
  const rect = expectDefined(id, 'rect')
  // Cancellation restores the exact graph coordinate, not its rounded display value.
  const before = expectDefined(xOf(store, rect), 'original x')
  expect(before).toBe(120.375)

  let input = await openNumberField(panel, propertyField(panel.root, 'x'))
  typeIntoInput(input, '77')
  await panel.settle()
  expect(xOf(store, rect)).toBe(77)
  pressKey(input, 'Escape')
  await panel.settle()
  expect(xOf(store, rect)).toBe(before)

  // A number too large to hold never reaches the layer, even while it is typed.
  input = await openNumberField(panel, propertyField(panel.root, 'x'))
  typeIntoInput(input, '1e309')
  await panel.settle()
  expect(xOf(store, rect)).toBe(before)
  pressKey(input, 'Enter')
  await panel.settle()

  input = await openNumberField(panel, propertyField(panel.root, 'x'))
  typeIntoInput(input, 'constructor')
  await panel.settle()
  pressKey(input, 'Enter')
  await panel.settle()
  expect(xOf(store, rect)).toBe(before)
  expect(propertyField(panel.root, 'x').hasAttribute('data-editing')).toBe(false)
})

test('NumberField Arrow keys honor Shift and Alt multipliers', async () => {
  const {
    panel,
    store,
    ids: [id]
  } = await panelWithRects(120)
  const rect = expectDefined(id, 'rect')
  const input = await openNumberField(panel, propertyField(panel.root, 'x'))

  pressKey(input, 'ArrowUp')
  await panel.settle()
  pressKey(input, 'ArrowUp', { shiftKey: true })
  await panel.settle()
  pressKey(input, 'ArrowDown', { altKey: true })
  await panel.settle()
  pressKey(input, 'Enter')
  await panel.settle()

  expect(xOf(store, rect)).toBe(120 + 10.9)
})

test('mixed numeric edits cancel per-node values and commit zero in one undo step', async () => {
  const { panel, store, ids } = await panelWithRects(120, 300)
  const values = () => store.getSelectedNodes().map((node) => node.x)
  const original = values()
  expect(original).toEqual([120, 300])
  let input = await openNumberField(panel, propertyField(panel.root, 'x'))
  typeIntoInput(input, '77')
  await panel.settle()
  expect(values()).toEqual([77, 77])
  pressKey(input, 'Escape')
  await panel.settle()
  expect(values()).toEqual(original)
  input = await openNumberField(panel, propertyField(panel.root, 'x'))
  typeIntoInput(input, '0')
  await panel.settle()
  pressKey(input, 'Enter')
  await panel.settle()
  expect(values()).toEqual([0, 0])
  store.undo.undo()
  await panel.settle()
  expect(values()).toEqual(original)
  expect(ids.map((id) => xOf(store, id))).toEqual(original)
})

test('NumberField exposes mixed state through canonical data attributes', async () => {
  const { panel } = await panelWithRects(120, 300)
  const field = propertyField(panel.root, 'x')
  expect(field.hasAttribute('data-mixed')).toBe(true)
  expect(field.hasAttribute('aria-valuenow')).toBe(false)
})

test('an untouched bound size sends nothing, and the next layer still takes a typed size', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const ids = createBoundSizeScene(store.graph, store.state.currentPageId)
  const widthOf = (id: string) => store.graph.getNode(id)?.width

  store.select([ids.remote])
  await panel.settle()
  // The panel gives the field the rounded width, 100; the bound field begins from 100.4.
  expect(spinbutton(panel.root, 'Width').getAttribute('aria-valuenow')).toBe('100.4')
  const input = await openNumberField(panel, propertyField(panel.root, 'width'))
  expect(propertyField(panel.root, 'width').hasAttribute('data-editing')).toBe(true)
  await blurInput(panel, input)
  expect(propertyField(panel.root, 'width').hasAttribute('data-editing')).toBe(false)
  expect(widthOf(ids.remote)).toBe(100.4)

  store.select([ids.frame])
  await panel.settle()
  expect(spinbutton(panel.root, 'Width').getAttribute('aria-valuenow')).toBe('100')
  const typed = await openNumberField(panel, propertyField(panel.root, 'width'))
  typeIntoInput(typed, '150')
  await panel.settle()
  pressKey(typed, 'Enter')
  await panel.settle()
  expect([widthOf(ids.frame), widthOf(ids.bar)]).toEqual([150, 70])
})
