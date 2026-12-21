import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { fillInput } from '#tests/helpers/components/authoring'
import {
  chooseTab,
  escapePicker,
  moveTrack,
  pickers,
  pressTrack,
  releaseTrack,
  selectedPaint,
  selectNewRect,
  sizeTrack,
  TRACK,
  toggleSwatch
} from '#tests/helpers/components/color-picker'
import { enterNumberField, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { byTestId } from '#tests/helpers/components/libraries'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import { bindVueUseWindow } from '#tests/helpers/components/vueuse-window'

// A shader's colour is edited in a picker opened from the fill picker; a drag there is one undo
// step, as any other drag in a picker is.

const teardown: (() => void)[] = []
beforeAll(() => {
  installDom()
  teardown.push(bindVueUseWindow())
})
afterAll(() => {
  for (const undo of teardown.splice(0).reverse()) undo()
  uninstallDom()
})

let mounted: { unmount(): void } | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** The Design panel over a new rectangle, its fill picker open. */
async function openPicker() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  selectNewRect(panel.store)
  await panel.settle()
  await toggleSwatch(panel)
  return { panel, store: panel.store }
}

/** The button of the open fill picker that expands or collapses an effect's settings. */
function settingsToggle(name: 'Expand' | 'Collapse', within: ParentNode = pickers()[0]) {
  return button(within, `${name} effect settings`)
}

async function expandSettings(panel: { settle(): Promise<void> }) {
  pressMouse(settingsToggle('Expand'))
  await settleFully(panel)
}

test('a drag in a shader colour’s picker is one undo step', async () => {
  const { panel, store } = await openPicker()
  await chooseTab(panel, 'shader')
  await expandSettings(panel)
  store.undo.clear()

  // The first colour setting of the shader's effect, read from its hex as the panel shows it.
  const setting = () =>
    expectDefined(
      [...pickers()[0].querySelectorAll<HTMLElement>('[data-property^="shader-"]')].find(
        (element) => element.querySelector('[data-test-id="color-hex-input"]')
      ),
      'colour setting'
    )
  const hex = () =>
    expectDefined(
      setting().querySelector<HTMLInputElement>('[data-test-id="color-hex-input"]'),
      'hex input'
    ).value
  const before = hex()

  pressMouse(button(setting(), 'Edit color'))
  await settleFully(panel)
  const area = expectDefined(
    pickers()[1]?.querySelector<HTMLElement>('.cursor-crosshair'),
    'colour area'
  )
  sizeTrack(area, TRACK)
  pressTrack(area, 0.9, TRACK * 0.1)
  for (let step = 1; step <= 8; step++) {
    moveTrack(area, 0.9 - (0.5 * step) / 8, TRACK * (0.1 + (0.4 * step) / 8))
  }
  releaseTrack(area, 0.4, TRACK * 0.5)
  await panel.settle()
  expect(hex()).not.toBe(before)
  const dragged = hex()

  // Escape closes the colour's picker, then the fill picker, keeping the colour.
  await escapePicker(panel)
  await escapePicker(panel)
  expect(pickers().length).toBe(0)
  await toggleSwatch(panel)
  await expandSettings(panel)
  expect(hex()).toBe(dragged)
  await escapePicker(panel)

  store.undo.undo()
  await panel.settle()
  await toggleSwatch(panel)
  await expandSettings(panel)
  expect(hex()).toBe(before)
})

test('leaving a shader for Image or Solid stops drawing it', async () => {
  const { panel, store } = await openPicker()
  const paint = () => selectedPaint(store)

  await chooseTab(panel, 'shader')
  expect(byTestId('shader-fill-picker')).toBeTruthy()
  await chooseTab(panel, 'image')
  expect(byTestId('fill-picker-image-well')).toBeTruthy()
  expect(document.querySelector('[data-test-id="shader-fill-picker"]')).toBeNull()
  expect(paint()?.imageHash).toBeUndefined()

  await chooseTab(panel, 'shader')
  await chooseTab(panel, 'solid')
  expect(paint()?.type).toBe('SOLID')
  await chooseTab(panel, 'image')
  expect(byTestId('fill-picker-image-well')).toBeTruthy()
  expect(document.querySelector('[data-test-id="shader-fill-picker"]')).toBeNull()
})

// A shader's colour stops, edited as a gradient fill's are.

const picker = () => byTestId('shader-fill-picker')

/** Opens a new rectangle's fill as a shader and gives it `preset` through the picker's JSON. */
async function shaderWith(preset: unknown) {
  const { panel } = await openPicker()
  await chooseTab(panel, 'shader')
  pressMouse(byTestId('shader-preset-toggle', picker()))
  await panel.settle()
  await fillInput(
    panel,
    expectDefined(picker().querySelector('textarea'), 'preset JSON'),
    JSON.stringify(preset)
  )
  pressMouse(byTestId('shader-preset-apply', picker()))
  await panel.settle()
  pressMouse(settingsToggle('Expand', picker()))
  await settleFully(panel)
  return panel
}

/** The shader's preset as the picker's JSON shows it. */
async function presetJSON(panel: { settle(): Promise<void> }): Promise<unknown> {
  pressMouse(byTestId('shader-preset-toggle', picker()))
  await panel.settle()
  const text = expectDefined(picker().querySelector('textarea'), 'preset JSON').value
  pressMouse(byTestId('shader-preset-toggle', picker()))
  await panel.settle()
  return JSON.parse(text)
}

type Stops = { color: string; position: number }[]
type MeshPreset = { components: { type: string; props: { stops: Stops } }[] }

test("a gradient's color stops are edited as a gradient fill's", async () => {
  const panel = await shaderWith({
    components: [
      {
        type: 'MeshGradient',
        props: {
          stops: [
            { color: '#0f0f13', position: 0 },
            { color: '#7c3aed', position: 1 }
          ]
        }
      }
    ]
  })
  const stops = picker().querySelector<HTMLElement>('[data-property=shader-stops]')
  expect(byTestId('fill-picker-gradient-bar', expectDefined(stops))).toBeTruthy()
  // The first stop's position, typed as the panel's number fields take it.
  const position = expectDefined(
    stops?.querySelector<HTMLElement>('[role=spinbutton]'),
    'first stop position'
  )
  await enterNumberField(panel, position, '30')
  expect(await presetJSON(panel)).toMatchObject({
    components: [
      {
        type: 'MeshGradient',
        props: {
          stops: [
            { color: '#0f0f13', position: 0.3 },
            { color: '#7c3aed', position: 1 }
          ]
        }
      }
    ]
  })
})

test('an effect drawn from its own colors takes stops that start from them', async () => {
  const panel = await shaderWith({
    components: [{ type: 'LinearGradient', props: { colorA: '#ff0000', colorB: '#0000ff' } }]
  })
  pressMouse(byTestId('shader-stops-add', picker()))
  await panel.settle()
  expect(await presetJSON(panel)).toMatchObject({
    components: [
      {
        type: 'LinearGradient',
        props: {
          stops: [
            { color: '#ff0000', position: 0 },
            { color: '#0000ff', position: 1 }
          ]
        }
      }
    ]
  })
  // Removing them goes back to the effect's own colors.
  pressMouse(byTestId('shader-stops-remove', picker()))
  await panel.settle()
  expect(JSON.stringify(await presetJSON(panel))).not.toContain('"stops"')
})

/** Drags the stop whose handle is `label` along the gradient bar to a fraction of its width. */
function dragStop(label: string, to: number): void {
  const handle = expectDefined(
    [...picker().querySelectorAll<HTMLElement>('[role=slider]')].find(
      (element) => element.getAttribute('aria-label') === label
    ),
    label
  )
  const bar = sizeBar()
  const from = (Number.parseFloat(handle.style.left) || 0) / 100
  const press = { bubbles: true, cancelable: true, button: 0, pointerId: 1 }
  const at = (x: number) => ({ ...press, clientX: x * TRACK, clientY: 6 })
  handle.dispatchEvent(new PointerEvent('pointerdown', at(from)))
  const steps = 10
  for (let step = 1; step <= steps; step++) {
    bar.dispatchEvent(new PointerEvent('pointermove', at(from + ((to - from) * step) / steps)))
  }
  bar.dispatchEvent(new PointerEvent('pointerup', at(to)))
}

function sizeBar(): HTMLElement {
  const bar = byTestId('fill-picker-gradient-bar', picker())
  sizeTrack(bar, 24)
  return bar
}

test('dragging a stop moves the stop, not the effect it belongs to', async () => {
  const panel = await shaderWith({
    components: [
      {
        type: 'MeshGradient',
        props: {
          stops: [
            { color: '#0f0f13', position: 0 },
            { color: '#7c3aed', position: 0.5 },
            { color: '#fde68a', position: 1 }
          ]
        }
      },
      { type: 'FilmGrain' }
    ]
  })
  // The list shows the top effect first, so the mesh gradient is the second row.
  pressMouse(settingsToggle('Collapse', picker()))
  await settleFully(panel)
  const mesh = expectDefined(
    picker().querySelector<HTMLElement>('[data-shader-effect=MeshGradient]'),
    'mesh gradient row'
  )
  pressMouse(settingsToggle('Expand', mesh))
  await settleFully(panel)

  dragStop('Gradient stop 2', 0.2)
  await panel.settle()
  const preset = (await presetJSON(panel)) as MeshPreset
  expect(preset).toMatchObject({ components: [{ type: 'MeshGradient' }, { type: 'FilmGrain' }] })
  expect(preset.components[0].props.stops[1].position).toBeCloseTo(0.2, 1)
})

test('a stop dragged past its neighbour stays the one being dragged', async () => {
  const panel = await shaderWith({
    components: [
      {
        type: 'MeshGradient',
        props: {
          stops: [
            { color: '#ff0000', position: 0 },
            { color: '#00ff00', position: 0.5 },
            { color: '#0000ff', position: 1 }
          ]
        }
      }
    ]
  })
  dragStop('Gradient stop 1', 0.8)
  await panel.settle()
  const preset = (await presetJSON(panel)) as MeshPreset
  const at = (color: string) =>
    preset.components[0].props.stops.find((stop) => stop.color === color)?.position
  expect(at('#ff0000')).toBeCloseTo(0.8, 1)
  expect(at('#00ff00')).toBe(0.5)
})
