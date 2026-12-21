import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

async function canvasBox() {
  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Canvas bounds unavailable')
  return box
}

// What strokes the pencil makes is checked in tests/app/editor/canvas/input/pencil.test.ts.
test('Shift+P draws the live freehand stroke', async () => {
  const box = await canvasBox()
  await editor.page.mouse.click(box.x + 40, box.y + 40)
  await editor.page.keyboard.press('Shift+KeyP')

  await editor.page.mouse.move(box.x + 120, box.y + 200)
  await editor.page.mouse.down()
  for (let i = 1; i <= 60; i++) {
    await editor.page.mouse.move(
      box.x + 120 + 5 * i,
      box.y + 200 + 40 * Math.sin((i / 60) * 2 * Math.PI)
    )
  }
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('pencil-live-stroke.png')
  await editor.page.mouse.up()
})
