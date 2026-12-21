import { detectPlatform } from '@tanstack/hotkeys'
import { defineComponent, h, ref, type Component } from 'vue'

import type { Vector } from '@open-pencil/scene-graph/primitives'
import { useCanvasInput } from '@open-pencil/vue/canvas'
import { useEditorKeyboard } from '@open-pencil/vue/editor/keyboard'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { installDom, mountInStore, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'

export interface HeldModifiers {
  shift: boolean
  alt: boolean
  meta: boolean
  ctrl: boolean
}

type ModifierKey = 'Shift' | 'Alt' | 'Meta' | 'Control'

const MODIFIER_CODES: Record<ModifierKey, string> = {
  Shift: 'ShiftLeft',
  Alt: 'AltLeft',
  Meta: 'MetaLeft',
  Control: 'ControlLeft'
}

const MODIFIER_FLAGS: Record<ModifierKey, keyof HeldModifiers> = {
  Shift: 'shift',
  Alt: 'alt',
  Meta: 'meta',
  Control: 'ctrl'
}

const POINTER_ID = 1
/** The size the canvas is drawn at, which decides what names the renderer shows and hits. */
const CANVAS_WIDTH = 1400
const CANVAS_HEIGHT = 1000

/** The modifier `Mod` means in the app's shortcuts on this platform: Meta on Apple, Control elsewhere. */
export function modKey(): ModifierKey {
  return detectPlatform() === 'mac' ? 'Meta' : 'Control'
}

/**
 * A canvas as the app wires it: `useCanvasInput` over a canvas element, with the editor's
 * keyboard bound to the window. Its pointer methods take canvas-element pixels, as a person's
 * mouse does, and dispatch the events a browser fires, so the canvas input reacts as in the app.
 * Build one with `mountCanvasInput` after `installDom()`.
 */
export interface CanvasInput {
  store: EditorStore
  canvas: HTMLCanvasElement
  /** What `useCanvasInput` returns: the drag in progress, the label edit, the cursor. */
  input: ReturnType<typeof useCanvasInput>
  /** The modifiers held now: Playwright's `keyboard.down` keeps them on every pointer event. */
  held: HeldModifiers
  settle(): Promise<void>
  /** Moves the pointer, which drags when the button is down. */
  move(x: number, y: number): void
  /** Moves the pointer to `to` in `steps` equal moves, as Playwright's `mouse.move` does. */
  glide(to: Vector, steps?: number): void
  /** Presses the primary button where the pointer is, or at `at`; `detail` counts a run of clicks. */
  down(at?: Vector, detail?: number): void
  /** Releases the primary button; `detail` is the count of the press it ends. */
  up(detail?: number): void
  /** Moves to a point and presses and releases there. */
  click(x: number, y: number): void
  /** A double-click: the second press counts two, as the browser's event detail does. */
  dblclick(x: number, y: number): void
  /** Moves to `from`, presses, moves to `to` in `steps` and releases. */
  drag(from: Vector, to: Vector, steps?: number): void
  /** Presses a modifier key and keeps it on every following event until `release`. */
  hold(key: ModifierKey): void
  release(key: ModifierKey): void
  /** Presses and releases a key on the window, with `init` adding modifiers or a `key`. */
  press(code: string, init?: KeyboardEventInit): KeyboardEvent
  /** Presses `code` with the app's `Mod` held, as Cmd+D or Ctrl+Z. */
  pressMod(code: string, init?: KeyboardEventInit): KeyboardEvent
  /** What a browser fires when it takes the mouse away from the canvas mid-gesture. */
  cancelPointer(): void
  /** Picks a tool by its key, as the keyboard does. */
  pickTool(code: string, init?: KeyboardEventInit): void
  /** Draws with a tool picked by `code`, dragging between two opposite corners. */
  draw(
    code: string,
    x: number,
    y: number,
    width: number,
    height: number,
    init?: KeyboardEventInit
  ): void
  unmount(): void
}

/** Stands in for the pointer capture a browser grants on the press; happy-dom has none. */
export function stubPointerCapture(canvas: HTMLElement): void {
  const captured = new Set<number>()
  Object.assign(canvas, {
    setPointerCapture: (id: number) => captured.add(id),
    releasePointerCapture: (id: number) => captured.delete(id),
    hasPointerCapture: (id: number) => captured.has(id)
  })
}

/**
 * Mounts the canvas input on `store`. The canvas element has no layout in happy-dom, so its
 * origin is the window's and a point's canvas pixels are its client pixels. Layers are hit as
 * the document's renderer finds them, so `attachCanvas(store)` comes first; names above frames,
 * sections and components are hit by that renderer's fonts at the store's zoom.
 */
export async function mountCanvasInput(
  store: EditorStore,
  beside?: Component
): Promise<CanvasInput> {
  const canvas = document.createElement('canvas')
  stubPointerCapture(canvas)
  document.body.append(canvas)
  const canvasRef = ref<HTMLCanvasElement | null>(canvas)
  const labelAt =
    (hit: 'hitTestSectionTitle' | 'hitTestComponentLabel' | 'hitTestFrameTitle') =>
    (cx: number, cy: number) => {
      const renderer = store.renderer
      if (!renderer) return null
      // What the frame the canvas drew last left behind: its zoom, page and layer names.
      const { zoom, panX, panY, currentPageId } = store.state
      renderer.zoom = zoom
      renderer.pageId = currentPageId
      renderer.worldViewport = {
        x: -panX / zoom,
        y: -panY / zoom,
        w: CANVAS_WIDTH / zoom,
        h: CANVAS_HEIGHT / zoom
      }
      renderer.labelCache.update(store.graph, renderer.pageId, store.state.sceneVersion)
      return renderer[hit](store.graph, cx, cy, store.state.rotationPreview)
    }
  let input: ReturnType<typeof useCanvasInput> | undefined
  const Host = defineComponent({
    setup() {
      useEditorKeyboard()
      input = useCanvasInput(
        canvasRef,
        store,
        labelAt('hitTestSectionTitle'),
        labelAt('hitTestComponentLabel'),
        labelAt('hitTestFrameTitle')
      )
      return () => h('div', beside ? [h(beside)] : [])
    }
  })
  const mounted: MountedComponent = await mountInStore(Host, {}, store)
  if (!input) throw new Error('The canvas input did not start')

  const held: HeldModifiers = { shift: false, alt: false, meta: false, ctrl: false }
  const pointer = { x: 0, y: 0, pressed: false }

  const flags = () => ({
    shiftKey: held.shift,
    altKey: held.alt,
    metaKey: held.meta,
    ctrlKey: held.ctrl
  })

  function mouse(type: string, detail = 1): void {
    const init = {
      bubbles: true,
      cancelable: true,
      clientX: pointer.x,
      clientY: pointer.y,
      button: 0,
      buttons: pointer.pressed ? 1 : 0,
      detail,
      ...flags()
    }
    canvas.dispatchEvent(new MouseEvent(type, init))
  }

  function pointerEvent(type: string): void {
    canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: 'mouse',
        pointerId: POINTER_ID,
        clientX: pointer.x,
        clientY: pointer.y,
        button: 0,
        ...flags()
      })
    )
  }

  function key(type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent(type, {
      code,
      key: code.startsWith('Key') ? code.slice(3).toLowerCase() : code,
      bubbles: true,
      cancelable: true,
      ...flags(),
      ...init
    })
    window.dispatchEvent(event)
    return event
  }

  const driver: CanvasInput = {
    store,
    canvas,
    input,
    held,
    settle: () => mounted.settle(),
    move(x, y) {
      pointer.x = x
      pointer.y = y
      mouse('mousemove')
    },
    down(at, detail = 1) {
      if (at) {
        pointer.x = at.x
        pointer.y = at.y
      }
      pointer.pressed = true
      pointerEvent('pointerdown')
      mouse('mousedown', detail)
    },
    up(detail = 1) {
      pointer.pressed = false
      pointerEvent('pointerup')
      mouse('mouseup', detail)
    },
    click(x, y) {
      driver.move(x, y)
      driver.down()
      driver.up()
    },
    dblclick(x, y) {
      driver.move(x, y)
      driver.down()
      driver.up()
      driver.down(undefined, 2)
      driver.up(2)
      mouse('dblclick', 2)
    },
    glide(to, steps = 10) {
      const from = { x: pointer.x, y: pointer.y }
      for (let step = 1; step <= steps; step++) {
        driver.move(
          from.x + ((to.x - from.x) * step) / steps,
          from.y + ((to.y - from.y) * step) / steps
        )
      }
    },
    drag(from, to, steps = 10) {
      driver.move(from.x, from.y)
      driver.down()
      driver.glide(to, steps)
      driver.up()
    },
    hold(name) {
      held[MODIFIER_FLAGS[name]] = true
      key('keydown', MODIFIER_CODES[name])
    },
    release(name) {
      held[MODIFIER_FLAGS[name]] = false
      key('keyup', MODIFIER_CODES[name])
    },
    press(code, init) {
      const down = key('keydown', code, init)
      key('keyup', code, init)
      return down
    },
    pressMod(code, init) {
      const mod = modKey()
      driver.hold(mod)
      const event = driver.press(code, init)
      driver.release(mod)
      return event
    },
    cancelPointer() {
      pointerEvent('pointercancel')
    },
    pickTool(code, init) {
      driver.press(code, init)
    },
    draw(code, x, y, width, height, init) {
      driver.pickTool(code, init)
      driver.drag({ x, y }, { x: x + width, y: y + height })
    },
    unmount() {
      // A press left down must not outlive the page: end it as the browser does.
      if (pointer.pressed) driver.up()
      mounted.unmount()
      canvas.remove()
    }
  }
  return driver
}

const opened: CanvasInput[] = []

/**
 * Installs the test window for a canvas with a renderer: CanvasKit and the fonts load first, as
 * layer names are hit by the renderer's fonts. Pair with `uninstallDom` and `closeCanvases`.
 */
export async function installCanvasDom(): Promise<void> {
  await loadCanvasResources()
  installDom()
}

/** A canvas over a new document, or over `store`, drawn by a renderer so layers can be hit; `beside` is a component rendered in the same app, so its popovers and the keyboard share overlays. */
export async function openCanvas(
  store: EditorStore = createEditorStore(),
  beside?: Component
): Promise<CanvasInput> {
  await attachCanvas(store)
  const canvas = await mountCanvasInput(store, beside)
  opened.push(canvas)
  return canvas
}

/** Unmounts every canvas `openCanvas` opened and closes their documents. */
export function closeCanvases(): void {
  for (const canvas of opened.splice(0)) {
    canvas.unmount()
    canvas.store.dispose()
  }
}
