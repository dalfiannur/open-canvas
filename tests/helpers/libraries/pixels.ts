import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import {
  createCanvasKitRasterCodec,
  headlessRenderNodes
} from '@open-pencil/core/io/formats/raster'

import type { EditorStore } from '@/app/editor/session'

/** The colour, as red, green, blue, alpha, of the middle of the layer `id` as the canvas draws it. */
export async function drawnCentre(store: EditorStore, id: string): Promise<number[]> {
  const png = await headlessRenderNodes(store.graph, store.state.currentPageId, [id], {
    format: 'PNG'
  })
  if (!png) throw new Error(`Layer ${id} draws nothing`)
  const image = createCanvasKitRasterCodec(await getCanvasKit()).decode(png)
  if (!image) throw new Error('The drawing does not decode')
  const offset = (Math.floor(image.height / 2) * image.width + Math.floor(image.width / 2)) * 4
  return Array.from(image.data.slice(offset, offset + 4))
}

/** A renderer on a surface of its own, with the editor's fonts loaded. */
async function loadedRenderer(): Promise<SkiaRenderer> {
  const ck = await getCanvasKit()
  const surface = ck.MakeSurface(1, 1)
  if (!surface) throw new Error('Failed to create CanvasKit surface')
  const renderer = new SkiaRenderer(ck, surface)
  await renderer.loadFonts()
  return renderer
}

/**
 * Loads CanvasKit and the editor's fonts, which a test window would send down the browser's
 * paths, for the panels that draw layers; run before the window is installed.
 */
export async function loadCanvasResources(): Promise<void> {
  await loadedRenderer()
}

/** Puts the document on screen, as its canvas does: panels that draw layers need its renderer. */
export async function attachCanvas(store: EditorStore): Promise<void> {
  const renderer = await loadedRenderer()
  store.setCanvasKit(renderer.ck, renderer)
  // No canvas element draws frames here, so the page switches a test makes would wait for one.
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
}
