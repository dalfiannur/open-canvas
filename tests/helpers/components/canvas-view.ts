import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/session'

export interface CanvasView {
  zoom: number
  panX: number
  panY: number
}

/** Shows the page at `view`: `panX`, `panY` is where the page's origin sits in the canvas. */
export function show(store: EditorStore, view: CanvasView): void {
  store.state.zoom = view.zoom
  store.state.panX = view.panX
  store.state.panY = view.panY
}

/** The canvas pixel `dx`, `dy` units past a layer's top-left corner, at the view shown now. */
export function at(store: EditorStore, id: string, dx = 0, dy = 0): Vector {
  const abs = store.graph.getAbsolutePosition(id)
  const { zoom, panX, panY } = store.state
  return { x: (abs.x + dx) * zoom + panX, y: (abs.y + dy) * zoom + panY }
}

/** The page point under a canvas pixel, at the view shown now. */
export function pageAt(store: EditorStore, x: number, y: number): Vector {
  const { zoom, panX, panY } = store.state
  return { x: (x - panX) / zoom, y: (y - panY) / zoom }
}

/** Holds a key down on the window, as a keyboard does until `releaseKey`. */
export function holdKey(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    code,
    key: code.startsWith('Key') ? code.slice(3).toLowerCase() : code,
    bubbles: true,
    cancelable: true,
    ...init
  })
  window.dispatchEvent(event)
  return event
}

export function releaseKey(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keyup', {
    code,
    key: code.startsWith('Key') ? code.slice(3).toLowerCase() : code,
    bubbles: true,
    cancelable: true,
    ...init
  })
  window.dispatchEvent(event)
  return event
}

export type TouchType = 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel'

/**
 * A touch event on `canvas` with `fingers` down, in canvas pixels. happy-dom has no touch input,
 * so the event carries the lists a browser's does. A finger lifted or cancelled is no longer in
 * `fingers`.
 */
export function touch(
  canvas: HTMLCanvasElement,
  type: TouchType,
  fingers: readonly Vector[]
): void {
  const list = fingers.map(({ x, y }, identifier) => ({
    identifier,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    target: canvas
  }))
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { touches: list, changedTouches: list, targetTouches: list })
  canvas.dispatchEvent(event)
}

/**
 * A drag of `files` over or onto `canvas` at a canvas point, as a browser fires it; returns
 * whether the canvas accepted it, by cancelling the event. happy-dom's `DataTransfer` neither
 * lists `Files` among its types nor reaches the event, so the event carries a stand-in with the
 * parts a drop reads.
 */
export function dragFiles(
  canvas: HTMLCanvasElement,
  type: 'dragenter' | 'dragover' | 'drop',
  files: readonly File[],
  x: number,
  y: number
): boolean {
  const event = new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: ['Files'], files, dropEffect: 'none', getData: () => '' }
  })
  return !canvas.dispatchEvent(event)
}

/** The hidden textarea the canvas types its text through while a text is edited. */
export function canvasTextInput(): HTMLTextAreaElement {
  const input = document.querySelector<HTMLTextAreaElement>('[data-canvas-text-input]')
  if (!input) throw new Error('No text is being edited')
  return input
}

/** Presses `code` on the text being edited, as a keyboard with its textarea focused does. */
export function pressInCanvasText(code: string): void {
  const init = { key: code, code, bubbles: true, cancelable: true }
  const input = canvasTextInput()
  input.dispatchEvent(new KeyboardEvent('keydown', init))
  input.dispatchEvent(new KeyboardEvent('keyup', init))
}

/** The `code` of the key that types `char` on a US layout; other characters stand for themselves. */
function keyCode(char: string): string {
  if (char === ' ') return 'Space'
  if (/[a-z]/i.test(char)) return `Key${char.toUpperCase()}`
  if (/\d/.test(char)) return `Digit${char}`
  return char
}

/** Types `text` into the text being edited, a key at a time as a keyboard does. */
export function typeInCanvasText(text: string): void {
  for (const char of text) {
    const input = canvasTextInput()
    const code = keyCode(char)
    const init = { key: char, code, bubbles: true, cancelable: true }
    input.dispatchEvent(new KeyboardEvent('keydown', init))
    input.value = char
    input.dispatchEvent(
      new InputEvent('input', { data: char, inputType: 'insertText', bubbles: true })
    )
    input.dispatchEvent(new KeyboardEvent('keyup', init))
  }
}
