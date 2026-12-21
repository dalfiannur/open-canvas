import { defineComponent, h, ref, type Component } from 'vue'

import type { Vector } from '@open-pencil/scene-graph/primitives'
import { useTextEdit } from '@open-pencil/vue/canvas/text-edit'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { DEFAULT_TOOLBAR_LAYOUT } from '@/app/editor/toolbar/layout'
import { updateToolbarLayout } from '@/app/settings/preferences/store'
import DesignPanel from '@/components/DesignPanel.vue'
import EditorToolbar from '@/components/toolbar/EditorToolbar.vue'

import { closeCanvases, openCanvas, type CanvasInput } from '#tests/helpers/components/canvas-input'
import {
  canvasTextInput,
  pressInCanvasText,
  show,
  typeInCanvasText
} from '#tests/helpers/components/canvas-view'
import { wait } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/** The canvas pixel the page's origin is shown at, at 100%. */
export const ORIGIN = 100

/** A canvas over a document, with the canvas's own text editing bound beside its input. */
export interface ToolCanvas extends CanvasInput {
  /** The canvas pixel of a page point, under the view `openToolCanvas` shows. */
  point(x: number, y: number): Vector
  /** Presses and releases twice on the page point `x`, `y`. */
  dblclickAt(x: number, y: number): void
  /** Clicks the page point `x`, `y`. */
  clickAt(x: number, y: number): void
  /** Drags between two page points. */
  dragBetween(from: Vector, to: Vector, steps?: number): void
  /** Types into the text being edited, once its input has bound, a key at a time. */
  type(text: string): Promise<void>
  /** Presses `code` on the text being edited, once its input has bound; `init` adds modifiers. */
  pressText(code: string, init?: KeyboardEventInit): Promise<void>
}

/** The toolbar and the Design panel, as the editor lays them out beside its canvas. */
export const ToolChrome = defineComponent({
  setup() {
    return () => h('div', [h(EditorToolbar), h(DesignPanel)])
  }
})

const typing: MountedComponent[] = []

/**
 * A canvas over `store` (a new document by default) showing the page at 100% with its origin
 * `ORIGIN` px in, with text editing bound as the editor canvas binds it, so a layer opened for
 * typing takes `typeInCanvasText`. `beside` is rendered in the same app, such as the panels.
 * Pair with `closeToolCanvases` and `installCanvasDom`.
 */
export async function openToolCanvas(
  store: EditorStore = createEditorStore(),
  beside?: Component
): Promise<ToolCanvas> {
  const canvas = await openCanvas(store, beside)
  const canvasRef = ref<HTMLCanvasElement | null>(canvas.canvas)
  typing.push(
    await mountInStore(
      defineComponent({
        setup() {
          useTextEdit(canvasRef, store)
          return () => h('div')
        }
      }),
      {},
      store
    )
  )
  show(store, { zoom: 1, panX: ORIGIN, panY: ORIGIN })
  const point = (x: number, y: number): Vector => ({ x: ORIGIN + x, y: ORIGIN + y })
  return Object.assign(canvas, {
    point,
    clickAt(x: number, y: number) {
      const at = point(x, y)
      canvas.click(at.x, at.y)
    },
    dblclickAt(x: number, y: number) {
      const at = point(x, y)
      canvas.dblclick(at.x, at.y)
    },
    dragBetween(from: Vector, to: Vector, steps?: number) {
      canvas.drag(point(from.x, from.y), point(to.x, to.y), steps)
    },
    async type(text: string) {
      await canvas.settle()
      // A key at a time with a turn of the event loop between, as a keyboard's are: what a key
      // starts, such as a spec's shorthand turning into a block, finishes before the next.
      for (const char of text) {
        typeInCanvasText(char)
        await wait(0)
      }
    },
    async pressText(code: string, init?: KeyboardEventInit) {
      await canvas.settle()
      if (!init) {
        pressInCanvasText(code)
        return
      }
      const event = { key: code, code, bubbles: true, cancelable: true, ...init }
      const input = canvasTextInput()
      input.dispatchEvent(new KeyboardEvent('keydown', event))
      input.dispatchEvent(new KeyboardEvent('keyup', event))
    }
  })
}

/** Shows every tool the toolbar keeps hidden, as Customize toolbar does. Put back by `closeToolCanvases`. */
export function showHiddenTools(): void {
  updateToolbarLayout({ ...structuredClone(DEFAULT_TOOLBAR_LAYOUT), hidden: [] })
}

/** Unmounts the text editing and every canvas `openToolCanvas` opened, and puts the toolbar's layout back. */
export function closeToolCanvases(): void {
  for (const panel of typing.splice(0)) panel.unmount()
  closeCanvases()
  updateToolbarLayout(structuredClone(DEFAULT_TOOLBAR_LAYOUT))
}
