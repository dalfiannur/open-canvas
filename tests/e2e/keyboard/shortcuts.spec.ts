import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const editor = useEditorSetup()

function getZoom() {
  return editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    return store.state.zoom
  })
}

// The pane's size comes from its laid-out canvas, which a window without layout cannot give.
test('Figma plus and minus shortcuts zoom around the active canvas center', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.zoomTo100()
    store.splitPane(store.activePaneId.value, 'horizontal')
  })
  await expect(editor.page.locator('[data-active-pane]')).toHaveCount(2)
  const splitHandle = editor.page.locator('[data-split-id]').first()
  const splitHandleBounds = await splitHandle.boundingBox()
  if (!splitHandleBounds) throw new Error('Expected canvas split handle')
  await editor.page.mouse.move(
    splitHandleBounds.x,
    splitHandleBounds.y + splitHandleBounds.height / 2
  )
  await editor.page.mouse.down()
  await editor.page.mouse.move(
    splitHandleBounds.x + 100,
    splitHandleBounds.y + splitHandleBounds.height / 2
  )
  await editor.page.mouse.up()
  const activeCanvas = editor.page.locator('[data-active-pane="true"]')
  const inactiveCanvas = editor.page.locator('[data-active-pane="false"]')
  const activeBounds = await activeCanvas.boundingBox()
  const inactiveBounds = await inactiveCanvas.boundingBox()
  if (!activeBounds || !inactiveBounds) throw new Error('Expected canvas pane bounds')
  expect(activeBounds.width).toBeLessThan(inactiveBounds.width)

  const readCenter = () =>
    editor.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      const center = store.viewportCanvasCenter()
      return { center, canvasPoint: store.screenToCanvas(center.x, center.y) }
    })
  // The pane reports its new size to the store once its resize observer runs, in whole CSS
  // pixels, as the canvas is sized.
  await expect
    .poll(async () => {
      const { center } = await readCenter()
      return Math.max(
        Math.abs(center.x - activeBounds.width / 2),
        Math.abs(center.y - activeBounds.height / 2)
      )
    })
    .toBeLessThan(1)
  const centerBefore = await readCenter()

  await editor.page.keyboard.press('Shift+Equal')
  await editor.canvas.waitForRender()
  const zoomedIn = await getZoom()
  const centerAfter = await readCenter()

  await editor.page.keyboard.press('Minus')
  await editor.canvas.waitForRender()

  const inactivePaneId = await inactiveCanvas.getAttribute('data-pane-id')
  if (!inactivePaneId) throw new Error('Expected inactive canvas pane')
  await editor.page.evaluate((paneId) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.closePane(paneId)
  }, inactivePaneId)
  await expect(editor.page.locator('[data-active-pane]')).toHaveCount(1)

  expect(centerAfter.center).toEqual(centerBefore.center)
  expect(centerAfter.canvasPoint.x).toBeCloseTo(centerBefore.canvasPoint.x)
  expect(centerAfter.canvasPoint.y).toBeCloseTo(centerBefore.canvasPoint.y)
  expect(zoomedIn).toBeGreaterThan(1)
  expect(await getZoom()).toBeLessThan(zoomedIn)
})
