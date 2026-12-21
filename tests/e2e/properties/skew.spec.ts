import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { skewDriver } from '#tests/helpers/properties/skew-driver'

const editor = useEditorSetupWithClear()
const skew = skewDriver(() => editor.page)

test.beforeEach(async () => {
  await editor.canvas.drawRect(200, 200, 120, 120)
  await editor.canvas.waitForRender()
})

test('the canvas menu and the Object menu offer the isometric faces', async () => {
  await editor.canvas.canvas.click({ button: 'right', position: { x: 260, y: 260 } })
  await skew.action('Isometric').hover()
  await skew.action('Top face').click()
  expect(await skew.turn()).toEqual([30, -30])

  await editor.page.getByRole('menubar').getByRole('menuitem', { name: 'Object' }).click()
  await skew.action('Isometric').hover()
  await skew.action('Lay flat').click()
  await expect.poll(skew.turn).toEqual([0, 0])
})
