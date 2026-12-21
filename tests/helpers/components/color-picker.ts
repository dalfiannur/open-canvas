import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'

import { stubPointerCapture } from '#tests/helpers/components/canvas-input'
import { chooseOption, pressKey, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { byTestId } from '#tests/helpers/components/libraries'
import type { MountedComponent } from '#tests/helpers/components/mount'
import { propertyItems } from '#tests/helpers/components/query'

/** What lets Vue patch: a mounted component or a canvas mounted beside one. */
type Settles = Pick<MountedComponent, 'settle'>

/** The width a stubbed slider, colour area or gradient bar is given; happy-dom lays nothing out. */
export const TRACK = 200

/** The picker's surfaces: the one opened from the swatch, and one opened from inside it. */
export const pickers = () => [...document.querySelectorAll<HTMLElement>('[data-picker-content]')]

/** Adds a rectangle with the default fill to the current page and selects it. */
export function selectNewRect(store: EditorStore): string {
  const id = store.createShape('RECTANGLE', 100, 100, 160, 120)
  store.select([id])
  return id
}

/** The first fill or stroke of the selected layer. */
export function selectedPaint(store: EditorStore, kind: 'fills' | 'strokes' = 'fills') {
  const id = [...store.state.selectedIds][0]
  return id ? (store.graph.getNode(id)?.[kind][0] ?? null) : null
}

/** The element `data-test-id` marks inside the open pickers. */
export function inPicker(testId: string): HTMLElement {
  return byTestId(testId, expectDefined(pickers()[0], 'open picker'))
}

/** Presses the first swatch of a property's list to open (or close) its picker. */
export async function toggleSwatch(
  panel: Settles,
  property: 'fills' | 'strokes' = 'fills'
): Promise<void> {
  const row = expectDefined(propertyItems(document.body, property)[0], `${property} row`)
  pressMouse(byTestId('fill-picker-swatch', row))
  await settleFully(panel)
}

/** Chooses a paint type tab of the open fill picker. */
export async function chooseTab(panel: Settles, type: string): Promise<void> {
  pressMouse(byTestId(`fill-picker-tab-${type}`))
  await settleFully(panel)
}

/** Chooses a colour format in the open picker's format select. */
export async function chooseFormat(panel: Settles, label: string): Promise<void> {
  await chooseOption(panel, byTestId('color-format-select'), label)
}

/** Gives `element` a box of `TRACK` by `height` and the pointer capture a browser grants on a press. */
export function sizeTrack(element: HTMLElement, height = 12): void {
  stubPointerCapture(element)
  element.getBoundingClientRect = () => new DOMRect(0, 0, TRACK, height)
}

function pointer(type: string, x: number, y = 6): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    pointerId: 1,
    isPrimary: true,
    pointerType: 'mouse',
    clientX: x,
    clientY: y
  })
}

/** A press on a sized track at `at`, a fraction of its width (and `y` pixels down, for an area). */
export function pressTrack(target: HTMLElement, at: number, y?: number): void {
  target.dispatchEvent(pointer('pointerdown', at * TRACK, y))
}

/** The pointer moving over a sized track to `to`, a fraction of its width. */
export function moveTrack(target: HTMLElement, to: number, y?: number): void {
  target.dispatchEvent(pointer('pointermove', to * TRACK, y))
}

/** The release of the press, at `at`, a fraction of the track's width. */
export function releaseTrack(target: HTMLElement, at: number, y?: number): void {
  target.dispatchEvent(pointer('pointerup', at * TRACK, y))
}

/** A drag on a sized track: a press at `from`, moves to `to`, and, with `release`, the release. */
export function dragTrack(
  target: HTMLElement,
  from: number,
  to: number,
  { release = true, steps = 6 }: { release?: boolean; steps?: number } = {}
): void {
  pressTrack(target, from)
  for (let step = 1; step <= steps; step++) moveTrack(target, from + ((to - from) * step) / steps)
  if (release) releaseTrack(target, to)
}

/** The track of the picker slider `testId`, sized and ready to drag. */
export function sliderTrack(testId: string): HTMLElement {
  const track = expectDefined(
    byTestId(testId).querySelector<HTMLElement>(':scope > [data-orientation="horizontal"]'),
    `${testId} track`
  )
  sizeTrack(track)
  return track
}

/** A click on a slider track at `ratio` of its width. */
export async function clickSlider(panel: Settles, testId: string, ratio: number): Promise<void> {
  const track = sliderTrack(testId)
  track.dispatchEvent(pointer('pointerdown', ratio * TRACK))
  track.dispatchEvent(pointer('pointerup', ratio * TRACK))
  await panel.settle()
}

/** The sliders of the open gradient bar: its stops. */
export function gradientStops(): HTMLElement[] {
  return [...byTestId('fill-picker-gradient-bar').querySelectorAll<HTMLElement>('[role=slider]')]
}

/** Opens the colour picker of a gradient stop, beside the fill picker, from the stop list's "Edit color" buttons. */
export async function openStopPicker(panel: Settles, which: 'first' | 'last'): Promise<void> {
  const buttons = [...expectDefined(pickers()[0]).querySelectorAll<HTMLElement>('button')].filter(
    (element) => element.getAttribute('aria-label') === 'Edit color'
  )
  pressMouse(expectDefined(which === 'first' ? buttons[0] : buttons.at(-1), 'Edit color button'))
  await settleFully(panel)
}

/** Presses Escape where the keyboard is and waits out the timers Reka's popups close on. */
export async function escapePicker(panel: Settles): Promise<void> {
  pressKey(document.activeElement ?? document.body, 'Escape')
  await settleFully(panel)
}
