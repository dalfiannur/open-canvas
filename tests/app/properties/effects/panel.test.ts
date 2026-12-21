import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { Effect } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { pressKey, pressMouse, typeIntoInput, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const shadow = (overrides: Partial<Effect> = {}): Effect => ({
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 12,
  spread: 0,
  visible: true,
  ...overrides
})

/** Mounts the Design panel over a selected 180×120 rectangle that has `effects`, settings expanded. */
async function panelWithEffects(
  effects: Effect[] = [shadow()],
  type: 'RECTANGLE' | 'TEXT' = 'RECTANGLE'
) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const layer = store.graph.createNode(type, store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 180,
    height: 120,
    effects
  })
  store.select([layer.id])
  await panel.settle()
  const effectsSection = () => section(panel.root, 'Effects')
  const effect = () => store.graph.getNode(layer.id)?.effects[0]
  await click(panel, button(effectsSection(), 'Expand effect settings'))
  return { panel, store, id: layer.id, effectsSection, effect }
}

async function settleOverlays(panel: MountedComponent) {
  await panel.settle()
  await wait(0)
  await panel.settle()
}

async function click(panel: MountedComponent, target: Element) {
  pressMouse(target)
  await settleOverlays(panel)
}

/** The spinbutton labelled `name`, as it reads while not being edited. */
function spinbutton(root: ParentNode, name: string): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>('[role="spinbutton"]')].find(
    (element) => element.getAttribute('aria-label') === name
  )
  if (!found) throw new Error(`No spinbutton named "${name}"`)
  return found
}

/** Types `text` into a number field and presses Enter, as a person does after focusing it. */
async function enterValue(panel: MountedComponent, field: HTMLElement, text: string) {
  field.focus()
  await panel.settle()
  await panel.settle()
  const input = expectDefined(field.querySelector('input'), 'number field input')
  typeIntoInput(input, text)
  pressKey(input, 'Enter')
  await panel.settle()
}

/** Picks `name` in the effect type menu of the section, which opens its list outside the panel. */
async function chooseType(panel: MountedComponent, within: HTMLElement, name: string) {
  const trigger = expectDefined(
    within.querySelector('[role="combobox"][aria-label="Effects"]'),
    'effect type menu'
  )
  await click(panel, trigger)
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (element) => element.textContent?.trim() === name
  )
  await click(panel, expectDefined(option, `option "${name}"`))
}

function pickerButton(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
    (element) => element.textContent?.trim() === label
  )
  if (!found) throw new Error(`No picker button named "${label}"`)
  return found
}

function field(root: ParentNode, property: string): HTMLElement {
  return expectDefined(
    root.querySelector<HTMLElement>(`[data-property=${JSON.stringify(property)}]`),
    `field ${property}`
  )
}

test('inline effect settings edit the blur, undo it, change the type, and remove the effect', async () => {
  const { panel, store, id, effectsSection, effect } = await panelWithEffects()
  await enterValue(panel, spinbutton(effectsSection(), 'Blur'), '20')
  expect(effect()?.radius).toBe(20)

  store.undo.undo()
  await panel.settle()
  expect(effect()?.radius).toBe(12)

  await chooseType(panel, effectsSection(), 'Layer blur')
  expect(effect()?.type).toBe('LAYER_BLUR')
  expect(spinbutton(effectsSection(), 'Blur').isConnected).toBe(true)

  await click(panel, button(effectsSection(), 'Remove effect'))
  expect(store.graph.getNode(id)?.effects).toEqual([])
  expect(effectsSection().querySelector('[data-slot="effect-settings"]')).toBeNull()
})

test('bind a shadow’s blur and colour to variables, and detach by typing', async () => {
  const { panel, id, store, effectsSection } = await panelWithEffects()
  const bindings = () => store.graph.getNode(id)?.boundVariables
  const create = async (property: string, option: string, name: string) => {
    await click(panel, button(field(effectsSection(), property), 'Apply variable'))
    await click(panel, pickerButton(option))
    const input = document.querySelector<HTMLInputElement>('input[placeholder="Variable name"]')
    typeIntoInput(expectDefined(input, 'variable name input'), name)
    await panel.settle()
    await click(panel, pickerButton('Create'))
  }
  const opacity = (root: HTMLElement) =>
    root.querySelector('[role="spinbutton"][aria-label="Opacity"]')

  await create('effects/0/radius', 'Create number variable from 12', 'Shadow/Blur')
  expect(field(effectsSection(), 'effects/0/radius').hasAttribute('data-bound')).toBe(true)
  expect(bindings()).toEqual({ 'effects/0/radius': expect.any(String) })

  expect(opacity(field(effectsSection(), 'effect-color'))).not.toBeNull()
  await create('effect-color', 'Create color variable from #000000', 'Shadow/Color')
  expect(field(effectsSection(), 'effect-color').textContent).toContain('Shadow/Color')
  // A bound colour takes its opacity from the variable.
  expect(opacity(field(effectsSection(), 'effect-color'))).toBeNull()
  expect(Object.keys(bindings() ?? {}).sort()).toEqual(['effects/0/color', 'effects/0/radius'])

  await enterValue(panel, field(effectsSection(), 'effects/0/radius'), '24')
  expect(bindings()).toEqual({ 'effects/0/color': expect.any(String) })
  expect(store.graph.getNode(id)?.effects[0]?.radius).toBe(24)
  expect(field(effectsSection(), 'effects/0/radius').hasAttribute('data-bound')).toBe(false)
})

test('switch an effect to Glass and edit its labelled settings', async () => {
  const { panel, effectsSection, effect } = await panelWithEffects()
  await chooseType(panel, effectsSection(), 'Glass')
  expect(effect()?.type).toBe('GLASS')

  const labels = () =>
    [...effectsSection().querySelectorAll('*')]
      .filter((element) => element.children.length === 0)
      .map((element) => element.textContent?.trim())
  for (const label of ['Light angle', 'Light intensity', 'Refraction', 'Depth', 'Dispersion']) {
    expect(labels()).toContain(label)
  }
  expect(labels()).toContain('Frost')

  await enterValue(panel, spinbutton(effectsSection(), 'Depth'), '12')
  expect(effect()?.glass?.depth).toBe(12)
})

test('switch an effect to Noise and Texture and edit their settings as Figma lays them out', async () => {
  const { panel, effectsSection, effect } = await panelWithEffects()
  await chooseType(panel, effectsSection(), 'Noise')
  // Figma 126 starts a noise monotone black at 25%, size 0.5, fully dense.
  expect(effect()).toMatchObject({
    type: 'NOISE',
    color: { r: 0, g: 0, b: 0, a: 0.25 },
    noise: { noiseType: 'MONOTONE', noiseSize: { x: 0.5, y: 0.5 }, density: 1 }
  })

  await click(panel, button(effectsSection(), 'Duo'))
  expect(effect()?.noise?.secondaryColor).toEqual({ r: 1, g: 1, b: 1, a: 0.25 })
  await enterValue(panel, spinbutton(effectsSection(), 'Density'), '40')
  expect(effect()?.noise?.density).toBe(0.4)

  await chooseType(panel, effectsSection(), 'Texture')
  expect(effect()).toMatchObject({
    type: 'TEXTURE',
    texture: { noiseSize: { x: 4, y: 4 }, clipToShape: false }
  })
  const clip = expectDefined(
    effectsSection().querySelector('[role="checkbox"][aria-label="Clip to shape"]'),
    'clip to shape checkbox'
  )
  await click(panel, clip)
  expect(effect()?.texture?.clipToShape).toBe(true)
})

test('a drop shadow shows behind transparent areas until unchecked', async () => {
  const { panel, store, effectsSection, effect } = await panelWithEffects()
  const checkbox = () =>
    expectDefined(
      effectsSection().querySelector<HTMLElement>(
        '[role="checkbox"][aria-label="Show behind transparent areas"]'
      ),
      'show behind checkbox'
    )
  expect(checkbox().getAttribute('aria-checked')).toBe('true')

  await click(panel, checkbox())
  expect(checkbox().getAttribute('aria-checked')).toBe('false')
  expect(effect()?.showShadowBehindNode).toBe(false)

  store.undo.undo()
  await panel.settle()
  expect(checkbox().getAttribute('aria-checked')).toBe('true')
  expect(effect()?.showShadowBehindNode).not.toBe(false)
})

test('turn a layer blur progressive and back to uniform', async () => {
  const blur = shadow({ type: 'LAYER_BLUR', color: { r: 0, g: 0, b: 0, a: 0 } })
  const { panel, effectsSection, effect } = await panelWithEffects([blur])
  const labels = () =>
    [...effectsSection().querySelectorAll('*')]
      .filter((element) => element.children.length === 0)
      .map((element) => element.textContent?.trim())
  expect(labels()).toContain('Blur')
  expect(labels()).not.toContain('Start')

  await click(panel, button(effectsSection(), 'Progressive'))
  // As in Figma, a blur turned progressive runs from none at the top to its radius at the bottom.
  expect(effect()?.progressive).toEqual({
    startRadius: 0,
    startOffset: { x: 0.5, y: 0 },
    endOffset: { x: 0.5, y: 1 }
  })
  expect(labels()).toContain('Start')
  expect(labels()).toContain('End')

  await enterValue(panel, spinbutton(effectsSection(), 'Start'), '4')
  expect(effect()?.progressive?.startRadius).toBe(4)

  await click(panel, button(effectsSection(), 'Uniform'))
  expect(effect()?.progressive).toBeUndefined()
})

test('a text layer’s shadow shows Spread disabled at 0, with Figma’s reason', async () => {
  const effects = [
    shadow({ color: { r: 0, g: 0, b: 0, a: 1 }, offset: { x: 0, y: 0 }, radius: 47, spread: 12 })
  ]
  const { panel, store, effectsSection } = await panelWithEffects(effects, 'TEXT')
  const rect = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 100,
    y: 200,
    width: 180,
    height: 120,
    effects
  })

  const reason = 'Spread is only supported for rectangles, ellipses, frames, and components'
  const disabled = spinbutton(effectsSection(), reason)
  expect(disabled.getAttribute('aria-disabled')).toBe('true')
  expect(disabled.textContent?.trim()).toBe('0')

  // The settings stay open for the next selection.
  store.select([rect.id])
  await panel.settle()
  await panel.settle()
  const spread = spinbutton(effectsSection(), 'Spread')
  expect(spread.hasAttribute('aria-disabled')).toBe(false)
  expect(spread.textContent?.trim()).toBe('12')
})
