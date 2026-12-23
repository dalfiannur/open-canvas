import type { Page } from '@playwright/test'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { setDesignIssuesOnCanvas } from '#tests/helpers/design-check'

const editor = useEditorSetup('/?test&no-rulers')

function buildScene(page: Page): Promise<void> {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const pageId = store.state.currentPageId
    const card = store.graph.createNode('FRAME', pageId, {
      name: 'Card',
      x: 80,
      y: 80,
      width: 320,
      height: 160,
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, visible: true, opacity: 1 }]
    })
    store.graph.createNode('TEXT', card.id, {
      name: 'Fine print',
      x: 16,
      y: 16,
      width: 200,
      height: 14,
      text: 'Terms apply',
      fontSize: 10,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
    })
    store.graph.createNode('RECTANGLE', card.id, {
      name: 'Swatch',
      x: 16,
      y: 60,
      width: 80,
      height: 60,
      fills: [{ type: 'SOLID', color: { r: 0.2, g: 0.4, b: 0.9, a: 1 }, visible: true, opacity: 1 }]
    })
    store.select([card.id])
    store.requestRender()
  })
}

function codeLine(page: Page, text: string) {
  return page.locator('[data-slot="code-editor"] .cm-line', { hasText: text })
}

/** The layer under the pointer on the canvas, which is separate from the code's layer. */
function hoveredLayer(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const id = store?.state.hoveredNodeId
    return id ? (store.graph.getNode(id)?.name ?? null) : null
  })
}

function focusedLayer(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const id = store?.state.codeFocusNodeId
    return id ? (store.graph.getNode(id)?.name ?? null) : null
  })
}

test.beforeEach(async () => {
  await editor.page.reload()
  await editor.canvas.waitForInit()
})

async function openCode(page: Page) {
  await page.getByTestId('properties-tab-code').click()
  await expect(codeLine(page, 'name="Swatch"')).toBeVisible()
}

test('the code layer and the canvas hover are drawn apart on the canvas', async () => {
  await buildScene(editor.page)
  await setDesignIssuesOnCanvas(editor.page, true)
  await openCode(editor.page)

  await codeLine(editor.page, 'name="Fine print"').click({ position: { x: 24, y: 8 } })
  await expect.poll(() => focusedLayer(editor.page)).toBe('Fine print')

  // Canvas hover is a separate mark: hovering another layer keeps the code's layer marked.
  await editor.canvas.hover(130, 170)
  await expect.poll(() => hoveredLayer(editor.page)).toBe('Swatch')
  await editor.canvas.waitForRender()
  const canvas = await editor.canvas.canvas.boundingBox()
  if (!canvas) throw new Error('Canvas has no bounding box')
  expect(
    await editor.page.screenshot({
      clip: { x: canvas.x + 60, y: canvas.y + 60, width: 360, height: 200 }
    })
  ).toMatchSnapshot('code-focus-and-hover.png')
})
