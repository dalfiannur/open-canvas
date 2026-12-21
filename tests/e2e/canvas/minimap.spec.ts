import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { minimapDriver } from '#tests/helpers/canvas/minimap/driver'

// Test runs leave the minimap out of their captures unless asked for it. What the minimap does
// with the pointer and its menus is covered by tests/app/editor/canvas/minimap.
test.beforeEach(async ({ page }) => {
  await page.goto('/?test&minimap')
  await new CanvasHelper(page).waitForInit()
})

test('the minimap pictures every screen of the page', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  const driver = minimapDriver(() => page)
  await driver.build()
  await expect(driver.minimap()).toBeVisible()
  await expect(driver.minimap().locator('canvas')).toHaveScreenshot('minimap-page.png')
  canvas.assertNoErrors()
})
