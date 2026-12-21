import type { Page } from '@playwright/test'

/** The Position section's isometric menu items, and the selected layer's turn. */
export function skewDriver(page: () => Page) {
  return {
    action: (name: string) => page().getByRole('menuitem', { name }),

    /** The selected layer's rotation and skew, in degrees. */
    turn() {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const [id] = store?.state.selectedIds ?? []
        const node = id ? store?.graph.getNode(id) : undefined
        return node && [node.rotation, node.skew]
      })
    }
  }
}
