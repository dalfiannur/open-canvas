import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { serveCommunityLibrary } from '#tests/helpers/libraries/community'

// Enabling and inserting a gallery library is covered by tests/app/libraries/community-manager.test.ts;
// how the dialog's Community group paints needs a real webview.
test('shows community libraries in a group of their own', async ({ page }) => {
  await serveCommunityLibrary(page)
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const manager = page.getByTestId('asset-libraries-dialog')
  const community = manager.getByRole('region', { name: 'Community' })
  await community.getByRole('button', { name: 'Enable library' }).click()
  await expect(community.getByRole('button', { name: 'Disable library' })).toBeVisible()
  await expect(manager).toHaveScreenshot('library-community.png', { animations: 'disabled' })
})
