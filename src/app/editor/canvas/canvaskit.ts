// Points Core at the CanvasKit binary and bundled fonts Vite serves;
// importing the module is what sets them, before anything loads.
import '@opencanvas/core/runtime-assets/install'
import { getCanvasKit } from '@opencanvas/core/canvaskit'

/**
 * Starts loading CanvasKit as the app starts, so a document the app opens with does not wait for
 * the binary after its own download; the canvas shares this load. A failed one is retried there.
 */
export function preloadCanvasKit(): void {
  getCanvasKit().catch(() => undefined)
}
