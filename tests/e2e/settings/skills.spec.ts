import type { Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

async function openSkills(page: Page) {
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  await page.getByRole('tab', { name: 'Skills', exact: true }).click()
}

async function upload(page: Page, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Upload skill' }).click()
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer })
}

// The list, details and delete are tests/app/settings/skills.test.ts; the browser's file
// chooser needs the real page.
test('a file that holds no skill is refused', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await openSkills(page)
  await upload(page, 'notes.zip', Buffer.from(zipSync({ 'README.md': strToU8('# Notes') })))
  await expect(page.getByRole('alert')).toBeVisible()
  // Only the skill Open Canvas ships is listed.
  await expect(page.locator('[data-item]:not([data-item="design-to-code"])')).toHaveCount(0)
})
