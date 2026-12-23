import type { Page } from '@playwright/test'

/** Specs on a page shown at 100% with its origin 100 px into the canvas. */
export function specDriver(page: () => Page) {
  return {
    /** Setup: a spec of `markdown` with its top-left at a page point, as dropping a file places one. */
    add(markdown: string, x: number, y: number) {
      return page().evaluate(
        async ({ markdown, x, y }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('Open Canvas store not initialized')
          await store.placeSpecMarkdown(store.state.currentPageId, { x, y }, markdown)
          store.clearSelection()
        },
        { markdown, x, y }
      )
    },

    /** Probe: the type and rounded height of each block of the page's first spec; null for none. */
    blockSizes(): Promise<[string, number][] | null> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        const spec = store.graph
          .getChildren(store.state.currentPageId)
          .find((node) => node.type === 'SPEC')
        if (!spec) return null
        return store.graph
          .getChildren(spec.id)
          .map((layer): [string, number] => [layer.type, Math.round(layer.height)])
      })
    },

    /** Probe: whether every text's faces are ready on the canvas, so its layout has settled. */
    fontsReady(): Promise<boolean> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const renderer = store?.renderer
        if (!store || !renderer) return false
        const texts = [...store.graph.getAllNodes()].filter((node) => node.type === 'TEXT')
        return texts.every((node) => renderer.nodeFontReadiness(node) === 'ready')
      })
    }
  }
}
