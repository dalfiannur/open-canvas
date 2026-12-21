import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

// Roles and keyboard navigation are tests/app/settings/tabs.test.ts; the pointer cursor and the
// screenshot need real CSS.
test('settings tabs show a pointer cursor and look right', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  const dialog = page.getByTestId('app-settings-dialog')
  for (const tab of await dialog.getByRole('tab').all()) {
    await expect(tab).toHaveCSS('cursor', 'pointer')
  }
  await expect(dialog.getByRole('tab', { name: 'General', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(dialog).toHaveScreenshot('settings-tabs-general.png')
})
