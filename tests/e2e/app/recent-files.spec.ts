import type { Page } from '@playwright/test'

import { allowAppBoot, APP_BOOT_TIMEOUT_MS, expect, test } from '#tests/e2e/fixtures'

/** Loads Home, or loads it again, within the app's own startup budget. */
async function showHome(page: Page, load: 'open' | 'reload' = 'open') {
  allowAppBoot()
  if (load === 'open') await page.goto('/?recent-files')
  else await page.reload()
  await expect(page.getByTestId('recent-files-home')).toBeVisible({ timeout: APP_BOOT_TIMEOUT_MS })
}

test.describe('a populated recent files list', () => {
  test.use({
    storageState: async ({ baseURL }, use) => {
      if (!baseURL) throw new Error('Browser test baseURL is required')
      await use({
        cookies: [],
        origins: [
          {
            origin: new URL(baseURL).origin,
            localStorage: [
              {
                name: 'open-pencil:preferences:v1',
                value: JSON.stringify({ version: 1, onboarding: { aiSetup: 'done' } })
              },
              {
                name: 'open-pencil:recent-documents',
                value: JSON.stringify(
                  Array.from({ length: 12 }, (_, index) => ({
                    id: `local:/design-${index}.fig`,
                    kind: 'local',
                    path: `/design-${index}.fig`,
                    name: `Recent design ${index}`,
                    updatedAt: '2026-01-01T00:00:00.000Z'
                  }))
                )
              }
            ]
          }
        ]
      })
    }
  })

  // The menus, limit setting and list are in tests/app/home/recent-files.test.ts; a reload, which
  // needs real storage, is checked here.
  // Each file's open button, not its actions menu.
  const openButton = (page: Page, name: RegExp) =>
    page.locator('[data-slot="trigger"]').and(page.getByRole('button', { name }))

  test('a file removed from Recents stays removed after a reload', async ({ page }) => {
    await showHome(page)
    const removed = openButton(page, /Recent design 0\b/)
    await expect(removed).toHaveCount(1)

    await page.getByRole('button', { name: 'Actions for Recent design 0', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Remove from recent', exact: true }).click()
    await expect(removed).toHaveCount(0)
    await expect(openButton(page, /Recent design 1\b/)).toHaveCount(1)

    await showHome(page, 'reload')
    await expect(openButton(page, /Recent design 1\b/)).toHaveCount(1)
    await expect(removed).toHaveCount(0)
  })

  test('the recent files limit in General settings persists across a reload', async ({ page }) => {
    await showHome(page)
    const documents = openButton(page, /Recent design/)
    await expect(documents).toHaveCount(10)

    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
    const limit = page.getByRole('combobox', { name: 'Number of recent files' })
    await limit.click()
    await page.getByRole('option', { name: '25', exact: true }).click()
    await page.getByTestId('app-settings-done').click()
    await expect(documents).toHaveCount(12)

    await showHome(page, 'reload')
    await expect(documents).toHaveCount(12)
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
    await expect(limit).toHaveText('25')
  })
})
