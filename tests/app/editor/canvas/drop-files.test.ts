import { afterAll, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h, ref } from 'vue'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'
import { useCanvasDrop } from '@open-pencil/vue/canvas/drop'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { dragFiles } from '#tests/helpers/components/canvas-view'
import { wait } from '#tests/helpers/components/interact'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

/** A blue 20 × 10 PNG, encoded by CanvasKit as a browser's canvas would. */
async function bluePNG(): Promise<File> {
  const ck = await getCanvasKit()
  const surface = expectDefined(ck.MakeSurface(20, 10), 'surface')
  surface.getCanvas().clear(ck.BLUE)
  const bytes = expectDefined(surface.makeImageSnapshot().encodeToBytes(), 'PNG bytes')
  surface.delete()
  return new window.File([Uint8Array.from(bytes)], 'photo.png', { type: 'image/png' })
}

const SVG =
  '<svg width="40" height="20" viewBox="0 0 40 20"><rect width="20" height="20" fill="#f00"/><rect x="20" width="20" height="20" fill="#0c8"/></svg>'

function placedLayers(store: EditorStore) {
  return store.graph.getChildren(store.state.currentPageId)
}

/** Waits until a drop's placing, which reads its files first, has put its layers in. */
async function placed(store: EditorStore, count: number) {
  for (let tries = 0; tries < 100 && placedLayers(store).length !== count; tries++) await wait(5)
}

test('mixed SVG and raster drops share placement, selection, and undo', async () => {
  const store = createEditorStore()
  await attachCanvas(store)
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  const canvasRef = ref<HTMLCanvasElement | null>(canvas)
  const mounted = await mountInStore(
    defineComponent({
      setup() {
        useCanvasDrop(canvasRef, store)
        return () => h('div')
      }
    }),
    {},
    store
  )
  try {
    const files = [new window.File([SVG], 'mark.svg'), await bluePNG()]
    const dragoverAccepted = dragFiles(canvas, 'dragover', files, 300, 200)
    dragFiles(canvas, 'drop', files, 300, 200)
    expect(dragoverAccepted).toBe(true)

    await placed(store, 2)
    expect({
      nodes: placedLayers(store).map((node) => ({ name: node.name, type: node.type })),
      selected: store.state.selectedIds.size,
      undoLabel: store.undo.undoLabel
    }).toEqual({
      nodes: [
        { name: 'mark', type: 'FRAME' },
        { name: 'photo', type: 'RECTANGLE' }
      ],
      selected: 2,
      undoLabel: 'Place files'
    })

    store.undoAction()
    expect(placedLayers(store)).toHaveLength(0)
    store.redoAction()
    expect(placedLayers(store)).toHaveLength(2)
  } finally {
    mounted.unmount()
    canvas.remove()
  }
})
