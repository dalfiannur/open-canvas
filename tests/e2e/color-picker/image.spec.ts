import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { fillDriver } from '#tests/helpers/canvas/fill-driver'
import { testPath } from '#tests/helpers/paths'
import { propertyItems } from '#tests/helpers/properties'

// What stays here of the image paint picker is the real file chooser; Escape-keeps semantics, scale
// mode, rotation and the adjustments are in tests/app/color-picker/image.test.ts.

const editor = useEditorSetupWithClear()
const fill = fillDriver(() => editor.page)

const picker = () => editor.page.locator('[data-picker-content]')

test('Escape after choosing an image through the file chooser keeps the image fill', async () => {
  await editor.canvas.drawRect(100, 100, 160, 120)
  await editor.canvas.waitForRender()
  await propertyItems(editor.page, 'fills')
    .first()
    .getByRole('button', { name: 'Fill', exact: true })
    .click()
  await picker().getByRole('button', { name: 'Image', exact: true }).click()
  const chooser = editor.page.waitForEvent('filechooser')
  await picker().getByRole('button', { name: 'Choose image' }).click()
  await (await chooser).setFiles(testPath('fixtures/vectorize/python_logo.png'))
  await expect.poll(async () => (await fill.selectedPaint())?.imageHash).toBeTruthy()
  const image = await fill.selectedPaint()
  expect(image).toMatchObject({ type: 'IMAGE' })

  await editor.page.keyboard.press('Escape')
  await expect(picker()).toBeHidden()
  expect(await fill.selectedPaint()).toEqual(image)
  editor.canvas.assertNoErrors()
})
