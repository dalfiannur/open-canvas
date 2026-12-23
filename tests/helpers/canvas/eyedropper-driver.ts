import type { Page } from '@playwright/test'

import type { Color } from '@open-pencil/scene-graph/primitives'

/** Layers to sample from and paint into. */
export function eyedropperDriver(page: () => Page) {
  return {
    /** The first selected layer's id, if any. */
    selectedId() {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        return [...store.state.selectedIds][0] ?? null
      })
    },

    /** Setup: gives the layer one opaque solid fill. */
    setFill(id: string, color: Color) {
      return page().evaluate(
        ([nodeId, value]) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('Open Canvas store not initialized')
          store.updateNodeWithUndo(nodeId, {
            fills: [{ type: 'SOLID', color: value, opacity: 1, visible: true }]
          })
        },
        [id, color] as const
      )
    }
  }
}
