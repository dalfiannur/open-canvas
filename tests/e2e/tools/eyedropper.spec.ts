import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { eyedropperDriver } from '#tests/helpers/canvas/eyedropper-driver'

const editor = useEditorSetup('/?test')
const eyedropper = eyedropperDriver(() => editor.page)

const SOURCE = { r: 1, g: 0, b: 0, a: 1 }
const TARGET = { r: 0.2, g: 0.4, b: 0.8, a: 1 }

/** A red source rectangle left of a blue target rectangle; the target ends up selected. */
async function sourceAndTarget() {
  const { canvas } = editor
  await canvas.drawRect(100, 120, 100, 100)
  const source = await eyedropper.selectedId()
  if (!source) throw new Error('Drawing the source rectangle selected nothing')
  await eyedropper.setFill(source, SOURCE)
  await canvas.drawRect(300, 120, 100, 100)
  const target = await eyedropper.selectedId()
  if (!target) throw new Error('Drawing the target rectangle selected nothing')
  await eyedropper.setFill(target, TARGET)
  return target
}

test('hovering shows the loupe with the color a click picks, until the pointer leaves', async () => {
  const { page, canvas } = editor
  await sourceAndTarget()
  const loupe = page.getByTestId('eyedropper-loupe')

  await canvas.pressKey('i')
  await canvas.hover(150, 170)
  await expect(loupe).toBeVisible()
  await expect(page.getByTestId('eyedropper-loupe-value')).toHaveText('FF0000')

  await page.mouse.move(0, 0)
  await expect(loupe).toBeHidden()
  await canvas.hover(150, 170)
  await expect(loupe).toBeVisible()
  await canvas.pressKey('Escape')
  await expect(loupe).toBeHidden()
})
