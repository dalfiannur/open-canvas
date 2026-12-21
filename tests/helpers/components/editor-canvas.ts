import { expectDefined } from '@open-pencil/test-support/assert'

import { setActiveEditorStore, useActiveEditorStoreRef } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import EditorCanvas from '@/components/EditorCanvas.vue'

import { stubPointerCapture } from '#tests/helpers/components/canvas-input'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/** The editor's canvas component, with the pointer reaching its own canvas element as a mouse does. */
export interface MountedEditorCanvas extends MountedComponent {
  /** The canvas the pointer events go to; it has no layout, so a client point is a canvas point. */
  canvas: HTMLCanvasElement
  move(x: number, y: number): void
  /** Presses and releases twice at a point, the second press counting two as the browser's does. */
  dblclick(x: number, y: number): void
  click(x: number, y: number): void
}

/**
 * Mounts `EditorCanvas` over `store`, which comes to the front as a tab does. The store needs a
 * renderer (`attachCanvas`) for the canvas to hit-test layers. Call `releaseEditorCanvas` after.
 */
export async function mountEditorCanvas(store: EditorStore): Promise<MountedEditorCanvas> {
  setActiveEditorStore(store)
  const mounted = await mountInStore(EditorCanvas, {}, store)
  const canvas = expectDefined(
    mounted.root.querySelector<HTMLCanvasElement>('[data-test-id="canvas-element"]'),
    'canvas element'
  )
  stubPointerCapture(canvas)
  const at = { x: 0, y: 0 }
  const mouse = (type: string, detail: number, buttons: number) =>
    canvas.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: at.x,
        clientY: at.y,
        button: 0,
        buttons,
        detail
      })
    )
  const pointer = (type: string) =>
    canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: 'mouse',
        pointerId: 1,
        clientX: at.x,
        clientY: at.y,
        button: 0
      })
    )
  const press = (detail: number) => {
    pointer('pointerdown')
    mouse('mousedown', detail, 1)
    pointer('pointerup')
    mouse('mouseup', detail, 0)
  }
  const move = (x: number, y: number) => {
    at.x = x
    at.y = y
    mouse('mousemove', 0, 0)
  }
  return {
    ...mounted,
    canvas,
    move,
    click(x, y) {
      move(x, y)
      press(1)
    },
    dblclick(x, y) {
      move(x, y)
      press(1)
      press(2)
      mouse('dblclick', 2, 0)
    }
  }
}

/** Forgets the store `mountEditorCanvas` put in front. */
export function releaseEditorCanvas(): void {
  useActiveEditorStoreRef().value = undefined
}
