import { ContextMenuPortal } from 'reka-ui'
import { defineComponent, h } from 'vue'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import type { Rect, Size, Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import CanvasMenu from '@/components/canvas/CanvasMenu.vue'
import CanvasMinimap from '@/components/canvas/minimap/CanvasMinimap.vue'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'

import { settleFully } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/** What the canvas draws the page on, in CSS pixels. */
export const CANVAS_SIZE = { width: 1280, height: 800 }

/**
 * The most frames the canvas draws before the tiles of a page are counted done. Each frame renders
 * what fits its time budget, so a slow machine needs many more than a fast one.
 */
const MAX_FRAMES = 2000

/**
 * Puts the document on a canvas that draws tiles, as the editor's scene canvas does. CanvasKit
 * and the fonts load before the test window is installed (`loadCanvasResources`).
 */
export async function attachTiledCanvas(store: EditorStore): Promise<SkiaRenderer> {
  const ck = await getCanvasKit()
  const renderer = new SkiaRenderer(
    ck,
    expectDefined(ck.MakeSurface(CANVAS_SIZE.width, CANVAS_SIZE.height))
  )
  await renderer.loadFonts()
  store.setCanvasKit(ck, renderer)
  // No canvas element reports frames here, so the page switches a test makes would wait for one.
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  return renderer
}

/** Draws frames of the page as the editor shows it, until its tiles and their backgrounds are done. */
export function drawTiles(store: EditorStore, renderer: SkiaRenderer): void {
  for (let frame = 0; frame < MAX_FRAMES; frame++) {
    renderer.renderFromEditorState(
      store.state,
      store.graph,
      store.textEditor,
      CANVAS_SIZE.width,
      CANVAS_SIZE.height,
      false,
      'scene',
      false
    )
    if (!renderer.tiledScenePending && !renderer.tiledSceneBackgroundPending) return
  }
  throw new Error('The tiles did not settle')
}

export interface MountedMinimap {
  panel: MountedComponent
  /** The map over the canvas, or null while it is not shown. */
  element(): HTMLElement | null
  /** The rectangle on the map that stands for the canvas's view. */
  viewportElement(): HTMLElement | null
  /** The map's size, which its style gives: the page has no layout here. */
  box(): Size
  /** Where the view's rectangle lies on the map, from its style. */
  viewportBox(): Rect
  /** Presses the primary button at a point of the map, which has its corner at the origin. */
  press(x: number, y: number): void
  move(x: number, y: number): void
  release(): void
  /** Opens the map's own right-click menu. */
  openMenu(): Promise<void>
  /** The page point at the centre of the canvas the map belongs to. */
  viewCenter(): Vector
  /** How many right-clicks reached the canvas's own menu rather than the map's. */
  canvasContextMenus(): number
}

const POINTER = { pointerId: 1, pointerType: 'mouse', bubbles: true, cancelable: true }

/** Gives `element` the layout happy-dom does not compute: its size, and its corner at the origin. */
function lay(element: HTMLElement, width: () => number, height: () => number): void {
  Object.defineProperties(element, {
    offsetWidth: { get: width },
    offsetHeight: { get: height },
    clientWidth: { get: width },
    clientHeight: { get: height }
  })
  element.getBoundingClientRect = () => new DOMRect(0, 0, width(), height())
}

/**
 * The minimap over a canvas area of `area` pixels, as the editor canvas places it, inside the
 * canvas's own right-click menu. The area has no layout in happy-dom, so it is given its size.
 */
export async function mountMinimap(
  store: EditorStore,
  area = { width: 1000, height: 700 }
): Promise<MountedMinimap> {
  const areaElement = document.createElement('div')
  document.body.append(areaElement)
  lay(
    areaElement,
    () => area.width,
    () => area.height
  )
  let reachedCanvas = 0
  const Host = defineComponent({
    setup() {
      return () =>
        h(AppContextMenuRoot, { modal: false }, () => [
          h(AppContextMenuTrigger, { asChild: true }, () =>
            h('div', { onContextmenu: () => reachedCanvas++ }, [
              h(CanvasMinimap, { view: store.state, area: areaElement })
            ])
          ),
          h(ContextMenuPortal, () => h(CanvasMenu))
        ])
    }
  })
  const panel = await mountInStore(Host, {}, store)
  const element = () => panel.root.querySelector<HTMLElement>('[data-test-id=canvas-minimap]')
  let laid: HTMLElement | null = null
  /** The map, laid out once it shows: its box is its style's. */
  const shown = () => {
    const map = element()
    if (map && map !== laid) {
      lay(
        map,
        () => Number.parseFloat(map.style.width),
        () => Number.parseFloat(map.style.height)
      )
      Object.assign(map, {
        setPointerCapture: () => undefined,
        releasePointerCapture: () => undefined
      })
      laid = map
    }
    return map
  }
  const target = () => expectDefined(shown(), 'minimap')
  const viewportElement = () =>
    panel.root.querySelector<HTMLElement>('[data-test-id=canvas-minimap-viewport]')
  const pointer = (type: string, x: number, y: number) =>
    target().dispatchEvent(
      new PointerEvent(type, { ...POINTER, clientX: x, clientY: y, button: 0 })
    )
  return {
    panel,
    element: shown,
    viewportElement,
    box: () => {
      const { width, height } = target().getBoundingClientRect()
      return { width, height }
    },
    viewportBox() {
      const { style } = expectDefined(viewportElement(), 'viewport rectangle')
      const [x = 0, y = 0] = [...style.transform.matchAll(/-?[\d.]+/g)].map(([n]) =>
        Number.parseFloat(n ?? '0')
      )
      return {
        x,
        y,
        width: Number.parseFloat(style.width),
        height: Number.parseFloat(style.height)
      }
    },
    press: (x, y) => pointer('pointerdown', x, y),
    move: (x, y) => pointer('pointermove', x, y),
    release: () => pointer('pointerup', 0, 0),
    async openMenu() {
      target().dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
      )
      await settleFully(panel)
    },
    canvasContextMenus: () => reachedCanvas,
    viewCenter() {
      const { panX, panY, zoom } = store.state
      return { x: (area.width / 2 - panX) / zoom, y: (area.height / 2 - panY) / zoom }
    }
  }
}
