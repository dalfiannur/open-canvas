import { expect, test } from '#tests/e2e/fixtures'

// The view switch shows once there is a file to arrange.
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
              value: JSON.stringify([
                {
                  id: 'local:/design.fig',
                  kind: 'local',
                  path: '/design.fig',
                  name: 'Recent design',
                  updatedAt: '2026-01-01T00:00:00.000Z'
                }
              ])
            }
          ]
        }
      ]
    })
  }
})

// The view switch's states are in tests/app/home/home-view.test.ts; only the page reload, which
// needs real storage, is checked here.
test('the chosen home view persists across a reload', async ({ page }) => {
  await page.goto('/?recent-files')
  const home = page.getByTestId('recent-files-home')
  await expect(home).toBeVisible()
  const list = home.getByRole('button', { name: 'List view', exact: true })
  await list.click()
  await expect(list).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(list).toHaveAttribute('aria-pressed', 'true')
})
