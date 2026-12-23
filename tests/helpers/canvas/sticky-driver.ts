import type { Page } from '@playwright/test'

import type { Color } from '@open-pencil/scene-graph/primitives'

import { showView } from '#tests/helpers/canvas/page-scene'

export interface StickyNoteSetup {
  x: number
  y: number
  text?: string
  author?: string
  color?: Color
  authorVisible?: boolean
}

/** The canvas point the page's origin is shown at, at 100%. */
const ORIGIN = 100

/** Sticky notes on a page shown at 100% with its origin 100 px into the canvas. */
export function stickyDriver(page: () => Page) {
  return {
    /** Setup: shows the page's origin at a known canvas point. */
    showOrigin() {
      return showView(page(), { zoom: 1, panX: ORIGIN, panY: ORIGIN })
    },

    /** Setup: notes centred on page points, for specs whose subject is how notes look. */
    add(notes: StickyNoteSetup[]) {
      return page().evaluate((specs) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        for (const spec of specs) {
          const note = store.createStickyNote(store.state.currentPageId, spec)
          const [body, author] = store.graph.getChildren(note.id)
          store.graph.updateNode(body.id, { text: spec.text ?? '' })
          store.graph.updateNode(author.id, { text: spec.author ?? '' })
          if (spec.color) store.setStickyColor([note.id], spec.color)
          if (spec.authorVisible === false) store.setStickyAuthorVisible([note.id], false)
          store.runLayoutForNode(note.id)
        }
        store.clearSelection()
      }, notes)
    }
  }
}
