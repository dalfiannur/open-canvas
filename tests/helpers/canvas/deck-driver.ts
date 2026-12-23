import type { Page } from '@playwright/test'

import type * as DeckStore from '#tests/helpers/canvas/deck-store'
import { pageModule } from '#tests/helpers/runner/browser/handle'

import { showView } from './page-scene'

/** A deck in the open document: its slides by section, the view it shows, and its removal. */
export function deckDriver(page: () => Page) {
  /** The deck builders and probes the page runs on its own editor store. */
  const decks = () => pageModule<typeof DeckStore>(page(), '/tests/helpers/canvas/deck-store.ts')
  return {
    /**
     * Makes the open document a deck whose sections hold `sections` slides each, as New slides
     * starts one and Shift+S adds to it, and returns the slides' IDs in the deck's order.
     */
    async open(sections: readonly number[]): Promise<string[]> {
      return (await decks()).evaluate((module, sections) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        return module.openDeckSlides(store, sections)
      }, sections)
    },

    /** Takes the deck away and makes the document a design again, for the tests after. */
    async close() {
      await page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) return
        store.focusSlide(null)
        for (const node of store.graph.getChildren(store.state.currentPageId)) {
          if (node.type === 'SLIDE_GRID') store.graph.deleteNode(node.id)
        }
        store.select([])
        store.setDocumentKind('design')
        store.undo.clear()
      })
    },

    /** Puts a slide on the stage, fitted, or with null shows the whole deck fitted. */
    async show(id: string | null) {
      await page().evaluate((id) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        store.focusSlide(id)
        store.zoomToFit()
        store.requestRender()
      }, id)
    },

    /** Shows the deck at `zoom` with the page's origin at `x`,`y` in the canvas. */
    place(zoom: number, x: number, y: number) {
      return showView(page(), { zoom, panX: x, panY: y })
    },

    /** Selects these slides or layers, or nothing. */
    async select(ids: readonly string[]) {
      await page().evaluate((ids) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        store.select([...ids])
        store.requestRender()
      }, ids)
    },

    /** Adds a red box to a slide reaching past its right edge, selected, and returns its ID. */
    async addBoxPastRightEdge(slideId: string): Promise<string> {
      return page().evaluate((slideId) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        const fill = { r: 0.9, g: 0.3, b: 0.2, a: 1 }
        const id = store.graph.createNode('RECTANGLE', slideId, {
          x: 1500,
          y: 300,
          width: 800,
          height: 400,
          fills: [{ type: 'SOLID', color: fill, opacity: 1, visible: true }]
        }).id
        store.select([id])
        return id
      }, slideId)
    },

    async order(): Promise<string[][]> {
      return (await decks()).evaluate((module) => {
        const store = window.openPencil?.getStore?.()
        return store ? module.slideOrder(store) : []
      })
    },

    /** Writes `text` large and black across a slide, and returns the text layer's ID. */
    async addText(slideId: string, text: string): Promise<string> {
      return page().evaluate(
        ({ slideId, text }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('Open Canvas store not initialized')
          const layer = store.graph.createNode('TEXT', slideId, {
            name: 'Title',
            x: 100,
            y: 100,
            width: 1700,
            height: 400,
            text,
            fontSize: 300,
            fontFamily: 'Inter',
            textAutoResize: 'NONE',
            fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
          })
          store.requestRender()
          return layer.id
        },
        { slideId, text }
      )
    },

    async addAnimatedBox(slideId: string, name = 'Box'): Promise<string> {
      return (await decks()).evaluate(
        (module, { slideId, name }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('Open Canvas store not initialized')
          return module.animateNewBox(store, slideId, name)
        },
        { slideId, name }
      )
    },

    /**
     * Adds a box with a shadow to a slide whose timeline waits for a trigger, so a presentation
     * holds it as its first keyframes have it: moved, turned, scaled, faded, recoloured, and its
     * shadow grown. Returns its ID.
     */
    async addTimelineBox(slideId: string): Promise<string> {
      return page().evaluate((slideId) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        const easing = { easing: 'LINEAR' as const }
        const track = (first: unknown, last: unknown) => ({
          operation: 'SET' as const,
          keyframes: [
            { time: 0, value: first, easing },
            { time: 1, value: last, easing }
          ]
        })
        const float = (value: number) => ({ type: 'FLOAT', value })
        const box = store.graph.createNode('RECTANGLE', slideId, {
          name: 'Timeline box',
          x: 600,
          y: 300,
          width: 400,
          height: 300,
          fills: [
            { type: 'SOLID', color: { r: 0.9, g: 0.3, b: 0.2, a: 1 }, opacity: 1, visible: true }
          ],
          effects: [
            {
              type: 'DROP_SHADOW',
              color: { r: 0, g: 0, b: 0, a: 0.4 },
              offset: { x: 0, y: 12 },
              radius: 8,
              spread: 0,
              visible: true
            }
          ],
          keyframeTracks: {
            'motion/translationX': track(float(200), float(0)),
            'motion/rotation': track(float(-15), float(0)),
            'motion/scale': track(
              { type: 'VECTOR', value: { x: 1.2, y: 1.2 } },
              { type: 'VECTOR', value: { x: 1, y: 1 } }
            ),
            opacity: track(float(0.7), float(1)),
            'fills/0/color': track(
              { type: 'COLOR', value: { r: 0.2, g: 0.5, b: 1, a: 1 } },
              { type: 'COLOR', value: { r: 0.9, g: 0.3, b: 0.2, a: 1 } }
            ),
            'effects/0/radius': track(float(40), float(8))
          } as never
        })
        store.graph.updateNode(slideId, {
          timeline: { duration: 2, autoplay: false, loop: false, muted: false }
        })
        return box.id
      }, slideId)
    },

    /**
     * A thick line a path preset travels along and a text a stagger brings in from above, which
     * a held timeline draws as their first moment has them: the line's first 40%, and the
     * letters 40 px up, turned and faded.
     */
    async addPresetLayers(slideId: string): Promise<void> {
      await page().evaluate((slideId) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        const ink = { r: 0.1, g: 0.12, b: 0.2, a: 1 }
        store.graph.createNode('VECTOR', slideId, {
          name: 'Travelling line',
          x: 300,
          y: 300,
          width: 1200,
          height: 0,
          vectorNetwork: {
            vertices: [
              { x: 0, y: 0 },
              { x: 1200, y: 0 }
            ],
            segments: [
              { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
            ],
            regions: []
          },
          strokes: [
            { type: 'SOLID', color: ink, opacity: 1, visible: true, weight: 40, align: 'CENTER' }
          ],
          strokeWeight: 40,
          motionPresets: [{ kind: 'path', settings: { type: 'travel', segment: 40 }, offset: 0 }]
        } as never)
        store.graph.createNode('TEXT', slideId, {
          name: 'Staggered text',
          x: 300,
          y: 600,
          width: 1200,
          height: 200,
          text: 'Staggered',
          fontFamily: 'Inter',
          fontSize: 160,
          fills: [{ type: 'SOLID', color: ink, opacity: 1, visible: true }],
          motionPresets: [
            {
              kind: 'text_stagger',
              settings: {
                rotationEnabled: true,
                rotationAmount: 30,
                opacityEnabled: true,
                opacityAmount: 40
              },
              offset: 0
            }
          ]
        } as never)
        store.graph.updateNode(slideId, {
          timeline: { duration: 2, autoplay: false, loop: false, muted: false }
        })
      }, slideId)
    },

    /** Whether a slide's build is playing on the canvas, as the Animate tab's Play starts it. */
    async buildPreviewPlaying(): Promise<boolean> {
      return page().evaluate(() => Boolean(window.openPencil?.getStore?.().state.buildPreview))
    },

    async animations(slideId: string): Promise<{ name: string; style: string; trigger: string }[]> {
      return (await decks()).evaluate((module, slideId) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        return module.slideBuild(store, slideId)
      }, slideId)
    },

    /** Moves a layer onto a slide at `x`, `y`. */
    async placeOnSlide(layerId: string, slideId: string, x: number, y: number) {
      await page().evaluate(
        ({ layerId, slideId, x, y }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('Open Canvas store not initialized')
          store.graph.reparentNode(layerId, slideId)
          store.graph.updateNode(layerId, { x, y })
        },
        { layerId, slideId, x, y }
      )
    },

    /** Sets a slide's speaker notes. */
    async setNotes(slideId: string, notes: string) {
      await page().evaluate(
        ({ slideId, notes }) => window.openPencil?.getStore?.().setSlideNotes(slideId, notes),
        { slideId, notes }
      )
    },

    /** Presents the deck from a slide, or from its start. */
    async present(slideId?: string) {
      await page().evaluate((id) => window.openPencil?.getStore?.().present(id), slideId)
    },

    /** Ends the presentation, if one is on. */
    async stopPresenting() {
      await page().evaluate(() => window.openPencil?.getStore?.().stopPresenting())
    },

    /** Where the presentation is: the slide on show, the steps of its build played, and all slides. */
    async presentation(): Promise<{ index: number; played: number; slideIds: string[] } | null> {
      return page().evaluate(() => {
        const status = window.openPencil?.getStore?.().state.presentation
        return status
          ? { index: status.index, played: status.played, slideIds: [...status.slideIds] }
          : null
      })
    },

    /** A white glow inside `parentId` that fades out and back over the first second of the loop. */
    async addFadingGlow(parentId: string): Promise<void> {
      await page().evaluate((parentId) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        const at = (time: number, value: number) => ({
          time,
          value: { type: 'FLOAT' as const, value },
          easing: { easing: 'LINEAR' as const }
        })
        store.graph.createNode('RECTANGLE', parentId, {
          name: 'Glow',
          width: 20,
          height: 20,
          fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
          keyframeTracks: {
            opacity: { operation: 'SET', keyframes: [at(0, 1), at(0.5, 0), at(1, 1)] }
          }
        })
      }, parentId)
    },

    /** The presenter's time on the slide's timeline, and a named layer's opacity in an island. */
    async islandLayerAt(
      islandId: string,
      layer: string
    ): Promise<{ time: number | null; opacity: number | null }> {
      return page().evaluate(
        ({ islandId, layer }) => {
          const host = document.querySelector(`[data-island="${islandId}"]`)
          const root = host?.shadowRoot ?? host
          const found = root?.querySelector<HTMLElement>(`[data-layer="${layer}"]`)
          const time = window.openPencil?.getStore?.().presentationTime() ?? null
          return { time, opacity: found ? Number(getComputedStyle(found).opacity) : null }
        },
        { islandId, layer }
      )
    }
  }
}
