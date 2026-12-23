import { expectDefined } from '@open-pencil/test-support/assert'

import { test, expect, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'

const NODE_COUNT = 200

test.describe('Zoom and pan', () => {
  let helper: CanvasHelper

  const viewport = () =>
    helper.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      return { panX: store.state.panX, panY: store.state.panY, zoom: store.state.zoom }
    })

  test.beforeAll(async ({ browser }) => {
    const page = await openPage(browser)
    helper = new CanvasHelper(page)
    await page.goto('/?test&no-chrome&no-rulers')
    await helper.waitForInit()

    await page.evaluate((count: number) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      const cols = Math.ceil(Math.sqrt(count))
      for (let i = 0; i < count; i++) {
        store.graph.createNode('RECTANGLE', store.state.currentPageId, {
          x: (i % cols) * 60,
          y: Math.floor(i / cols) * 60,
          width: 50,
          height: 50,
          fills: [
            { type: 'SOLID', color: { r: 0.5, g: 0.5, b: 0.8, a: 1 }, visible: true, opacity: 1 }
          ]
        })
      }
      store.requestRender()
    }, NODE_COUNT)
    await helper.waitForRender()
  })

  test.afterAll(async () => {
    await helper.page.close()
  })

  test('wheel zoom updates viewport correctly', async () => {
    const before = await helper.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      return { panX: store.state.panX, panY: store.state.panY, zoom: store.state.zoom }
    })

    // Use Playwright's native mouse.wheel with Control key held for zoom
    const box = expectDefined(await helper.canvas.boundingBox(), 'canvas bounds')
    await helper.page.mouse.move(box.x + 400, box.y + 300)
    await helper.page.keyboard.down('Control')
    await helper.page.mouse.wheel(0, -100)
    await helper.page.keyboard.up('Control')

    await expect.poll(async () => (await viewport()).zoom).not.toBe(before.zoom)
    helper.assertNoErrors()
  })

  test('wheel pan updates viewport correctly', async () => {
    const before = await helper.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      return { panX: store.state.panX, panY: store.state.panY }
    })

    const box = expectDefined(await helper.canvas.boundingBox(), 'canvas bounds')
    await helper.page.mouse.move(box.x + 400, box.y + 300)

    // Playwright wheel without ctrl → pan
    await helper.page.mouse.wheel(100, 50)

    await expect.poll(async () => (await viewport()).panX).toBeLessThan(before.panX)
    await expect.poll(async () => (await viewport()).panY).toBeLessThan(before.panY)
    helper.assertNoErrors()
  })

  test('useRafFn loop picks up renderVersion changes', async () => {
    // Ensure clean state, wait for any pending renders
    await helper.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      store.state.panX = 0
      store.state.panY = 0
      store.state.zoom = 1
      store.clearSelection()
      store.requestRender()
    })
    await waitForSettledScene(helper.page)
    const before = await helper.screenshotCanvas()

    // Change fill color — always visible
    await helper.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      const pageNode = store.graph.getNode(store.state.currentPageId)
      if (!pageNode) throw new Error(`Page ${store.state.currentPageId} not found`)
      const firstId = pageNode.childIds[0]
      if (!firstId) throw new Error('First page child not found')
      store.graph.updateNode(firstId, {
        fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
      })
      store.requestRender()
    })
    await waitForSettledScene(helper.page)

    const after = await helper.screenshotCanvas()
    expect(Buffer.from(before)).not.toEqual(Buffer.from(after))

    // Restore
    await helper.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      const pageNode = store.graph.getNode(store.state.currentPageId)
      if (!pageNode) throw new Error(`Page ${store.state.currentPageId} not found`)
      const firstId = pageNode.childIds[0]
      if (!firstId) throw new Error('First page child not found')
      store.graph.updateNode(firstId, {
        fills: [
          { type: 'SOLID', color: { r: 0.5, g: 0.5, b: 0.8, a: 1 }, visible: true, opacity: 1 }
        ]
      })
      store.requestRender()
    })
    await helper.waitForRender()
  })

  test('useRafFn loop picks up selection changes', async () => {
    const before = await helper.screenshotCanvas()

    await helper.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      const pageNode = store.graph.getNode(store.state.currentPageId)
      if (!pageNode) throw new Error(`Page ${store.state.currentPageId} not found`)
      const firstId = pageNode.childIds[0]
      if (!firstId) throw new Error('First page child not found')
      store.select([firstId])
    })
    await waitForSettledScene(helper.page)

    const after = await helper.screenshotCanvas()
    // Selection border should change the rendering
    expect(Buffer.from(before)).not.toEqual(Buffer.from(after))

    await helper.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      store.clearSelection()
    })
    await helper.waitForRender()
  })
})
