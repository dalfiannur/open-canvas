import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

// Language, mirroring and snapping are covered by tests/app/settings/general.test.ts; this keeps
// the canvas, which only the real editor renders.
test('the canvas stays left to right while Arabic mirrors the interface', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-language').click()
  await page.getByRole('option', { name: 'العربية' }).click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  // The canvas and what describes it stay left to right.
  await expect(page.getByTestId('canvas-area')).toHaveAttribute('dir', 'ltr')
})
