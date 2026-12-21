import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import {
  createMixedSelectionScene,
  type MixedLayer
} from '#tests/helpers/canvas/mixed-selection/scene'
import {
  chooseOption,
  enterNumberField,
  pressKey,
  settleFully
} from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'

// Figma desktop 126, probed with the same layers: a multi-selection shows layout, typography for
// its text, strokes of the layers that have them, selection colors, and the spacing of a row.

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** Mounts the Design panel over the mixed-selection scene, with `layers` selected. */
async function select(...layers: MixedLayer[]) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const ids = createMixedSelectionScene(store.graph, store.state.currentPageId)
  store.select(layers.map((layer) => ids[layer]))
  await panel.settle()
  const field = (property: string) =>
    expectDefined(
      panel.root.querySelector<HTMLElement>(`[data-property=${JSON.stringify(property)}]`),
      property
    )
  /** One field of each layer, in the order asked. */
  const read = (key: string, ...among: MixedLayer[]) =>
    among.map((layer) => {
      const node = store.graph.getNode(ids[layer])
      return node ? structuredClone(node[key as keyof typeof node] ?? null) : null
    })
  const typeInto = (property: string, value: string) =>
    enterNumberField(panel, field(property), value)
  return { panel, store, field, read, typeInto }
}

test('font size edits every selected text in one undo step and leaves the rest alone', async () => {
  const { panel, store, field, read, typeInto } = await select('textA', 'textB', 'rectA')
  expect(section(panel.root, 'Typography')).toBeDefined()
  expect(field('fontSize').hasAttribute('data-mixed')).toBe(true)

  await typeInto('fontSize', '20')
  expect(read('fontSize', 'textA', 'textB')).toEqual([20, 20])

  store.undo.undo()
  expect(read('fontSize', 'textA', 'textB')).toEqual([16, 24])
})

test('text resizing applies to the text among other layers', async () => {
  const { panel, read } = await select('textA', 'textB', 'rectA')
  button(section(panel.root, 'Layout'), 'Fixed size').click()
  await panel.settle()
  expect(read('textAutoResize', 'textA', 'textB')).toEqual(['NONE', 'NONE'])
})

test('flow reads mixed for frames with different layouts and sets them all', async () => {
  const { panel, read } = await select('frame', 'auto')
  const vertical = button(section(panel.root, 'Layout'), 'Vertical layout')
  expect(vertical.getAttribute('aria-pressed')).toBe('false')
  vertical.click()
  await panel.settle()
  expect(read('layoutMode', 'frame', 'auto')).toEqual(['VERTICAL', 'VERTICAL'])
})

test('a stroke on some layers shows as theirs and an edit strokes them all', async () => {
  const { panel, read, typeInto } = await select('rectA', 'ellipse')
  expect(section(panel.root, 'Stroke').textContent).not.toContain(
    'Click + to replace mixed strokes'
  )

  await typeInto('stroke-weight', '3')
  const strokes = read('strokes', 'rectA', 'ellipse')
  expect(strokes.map((list) => (list as Array<{ weight: number }>)[0]?.weight)).toEqual([3, 3])
})

test('spacing reads the gaps of a row and spaces it from its first layer', async () => {
  const { field, read, typeInto } = await select('rectA', 'rectB')
  expect(field('selection-spacing').getAttribute('aria-valuenow')).toBe('40')

  await typeInto('selection-spacing', '10')
  expect(read('x', 'rectA', 'rectB')).toEqual([0, 110])
})

test('selection colors recolour every paint that uses a colour', async () => {
  const { panel, read } = await select('rectA', 'ellipse')
  const colors = expectDefined(
    panel.root.querySelector<HTMLElement>('[data-test-id=selection-colors]'),
    'selection colors'
  )
  const inputs = colors.querySelectorAll<HTMLInputElement>('input[aria-label="Selection colors"]')
  expect(inputs).toHaveLength(3)

  const black = expectDefined(inputs[0], 'first color')
  expect(black.value).toBe('000000')
  black.value = '00FF00'
  black.dispatchEvent(new Event('input', { bubbles: true }))
  black.dispatchEvent(new Event('change', { bubbles: true }))
  pressKey(black, 'Enter')
  await settleFully(panel)
  const strokes = read('strokes', 'rectA')
  expect((strokes[0] as Array<{ color: { g: number } }>)[0]?.color.g).toBe(1)
})

test('stroke position edits every selected layer', async () => {
  const { panel, field, read } = await select('rectA', 'textA')
  const position = field('stroke-align')
  expect(position.textContent).toContain('Mixed')
  await chooseOption(panel, position, 'Center')
  expect(read('strokeAlign', 'rectA', 'textA')).toEqual(['CENTER', 'CENTER'])
})
