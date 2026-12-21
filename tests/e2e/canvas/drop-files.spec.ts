import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

async function dispatchMixedFileDrop() {
  return editor.page.getByTestId('canvas-element').evaluate(async (canvas) => {
    const bounds = canvas.getBoundingClientRect()
    const svg = new File(
      [
        '<svg width="40" height="20" viewBox="0 0 40 20"><rect width="20" height="20" fill="#f00"/><rect x="20" width="20" height="20" fill="#0c8"/></svg>'
      ],
      'mark.svg'
    )
    const rasterCanvas = document.createElement('canvas')
    rasterCanvas.width = 20
    rasterCanvas.height = 10
    const context = rasterCanvas.getContext('2d')
    if (!context) throw new Error('Canvas context unavailable')
    context.fillStyle = '#00f'
    context.fillRect(0, 0, 20, 10)
    const blob = await new Promise<Blob>((resolve, reject) => {
      rasterCanvas.toBlob((value) => {
        if (value) resolve(value)
        else reject(new Error('PNG failed'))
      })
    })
    const image = new File([blob], 'photo.png', { type: 'image/png' })
    const transfer = new DataTransfer()
    transfer.items.add(svg)
    transfer.items.add(image)
    const eventOptions = {
      bubbles: true,
      cancelable: true,
      clientX: bounds.left + 300,
      clientY: bounds.top + 200,
      dataTransfer: transfer
    }
    const dragoverAccepted = !canvas.dispatchEvent(new DragEvent('dragover', eventOptions))
    canvas.dispatchEvent(new DragEvent('drop', eventOptions))
    return dragoverAccepted
  })
}

// What a drop places, selects and undoes is checked in tests/app/editor/canvas/drop-files.test.ts.
test('a dropped SVG draws its colours', async () => {
  expect(await dispatchMixedFileDrop()).toBe(true)

  await expect
    .poll(() =>
      editor.page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        return store?.graph.getChildren(store.state.currentPageId).length ?? 0
      })
    )
    .toBe(2)
  await editor.canvas.waitForRender()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('dropped-svg-multicolor.png')
  editor.canvas.assertNoErrors()
})
