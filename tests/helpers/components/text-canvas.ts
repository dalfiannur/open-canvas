import { defineComponent, h, ref, type Component } from 'vue'

import { useTextEdit } from '@open-pencil/vue/canvas/text-edit'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { requestTextLink } from '@/app/editor/text-link'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { show } from '#tests/helpers/components/canvas-view'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

/** The canvas of the app with its text editing: pointer and keys on the canvas, typing in its textarea. */
export interface TextCanvas extends CanvasInput {
  /** The text editing the canvas is wired to; unmounted with the canvas. */
  typing: MountedComponent
}

/**
 * Opens a document drawn by a renderer, shown at 100% with its origin at the canvas's, and wires
 * the canvas's pointer, keyboard and text editing to it as the app does; `beside` is a component
 * mounted in the same app, such as the Design panel. Unmount with `unmount`.
 */
export async function openTextCanvas(
  store: EditorStore = createEditorStore(),
  beside?: Component
): Promise<TextCanvas> {
  await attachCanvas(store)
  const canvas = await mountCanvasInput(store, beside)
  const canvasRef = ref<HTMLCanvasElement | null>(canvas.canvas)
  const typing = await mountInStore(
    defineComponent({
      setup() {
        useTextEdit(canvasRef, store, { addLink: requestTextLink })
        return () => h('div')
      }
    }),
    {},
    store
  )
  show(store, { zoom: 1, panX: 0, panY: 0 })
  const unmountCanvas = canvas.unmount
  return Object.assign(canvas, {
    typing,
    unmount() {
      typing.unmount()
      unmountCanvas()
      store.dispose()
    }
  })
}
