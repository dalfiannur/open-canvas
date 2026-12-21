import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

// Navigation, the dirty guard and focus return are tests/app/settings/model-editor.test.ts; what
// stays here needs real layout and CSS animations.
test('model editing keeps the Settings dialog the same size', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-section-ai').click()
  const dialog = page.getByTestId('app-settings-dialog')
  await expect(dialog).toBeVisible()
  await dialog.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished))
  })
  const before = await dialog.boundingBox()
  await page.getByTestId('settings-add-model').click()
  await expect(page.getByTestId('settings-model-editor')).toBeVisible()
  expect(await dialog.boundingBox()).toEqual(before)
  await page.getByTestId('settings-editor-back').click()
  await expect(page.getByTestId('settings-model-editor')).toHaveCount(0)
  expect(await dialog.boundingBox()).toEqual(before)
})

test('the Settings dialog does not animate with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 900, height: 700 })
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-section-ai').click()
  await expect(page.getByTestId('app-settings-dialog')).toHaveCSS('animation-name', 'none')
})
