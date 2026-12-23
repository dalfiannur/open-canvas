import type { Page } from '@playwright/test'

import { expect } from '#tests/e2e/fixtures'

/**
 * Whether the canvas has resized to span the window, as it does once a board's panels close. It
 * resizes a frame after its box does, writing its width and moving the view in one step, so its
 * own width says the view has moved too.
 */
function canvasFillsWindow(page: Page): Promise<boolean> {
  return page
    .getByTestId('canvas-element')
    .evaluate((canvas) => canvas.style.width === `${window.innerWidth}px`)
}

/** A FigJam board in the open document: its kind, its page, and the view it shows. */
export function boardDriver(page: () => Page) {
  /** Whether the design showed its panels before the board opened, to show them again after. */
  let designPanels = true
  return {
    /**
     * Makes the open document a board on FigJam's #F5F5F5 page, as New board starts one. A board
     * shows no panels: they close as it opens, the canvas takes their room, and the view moves to
     * keep the page in place. Setup waits until it has, so a view set next stays put.
     */
    async open() {
      designPanels = !(await canvasFillsWindow(page()))
      await page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        store.setDocumentKind('board')
        store.state.pageColor = { r: 245 / 255, g: 245 / 255, b: 245 / 255, a: 1 }
        store.requestRender()
      })
      await expect.poll(() => canvasFillsWindow(page())).toBe(true)
    },

    /**
     * Makes the open document a design again, which shows its panels again if it showed them
     * before, for the tests after; it waits until they are back, as `open` waits for them to go.
     */
    async close() {
      await page().evaluate(() => {
        window.openPencil?.getStore?.().setDocumentKind('design')
      })
      await expect.poll(() => canvasFillsWindow(page())).toBe(!designPanels)
    },

    /** Shows the board at `zoom` with the canvas origin at the view's top-left corner. */
    async showAt(zoom: number) {
      await page().evaluate((zoom) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        store.state.zoom = zoom
        store.state.panX = 0
        store.state.panY = 0
        store.requestRender()
      }, zoom)
    },

    /** Adds a rectangle, which a board keeps though its tools draw none. */
    async addRectangle(x: number, y: number, width: number, height: number) {
      await page().evaluate(
        ({ x, y, width, height }) => {
          window.openPencil?.getStore?.().createShape('RECTANGLE', x, y, width, height)
        },
        { x, y, width, height }
      )
    }
  }
}
