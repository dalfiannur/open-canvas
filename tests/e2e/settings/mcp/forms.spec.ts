import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

async function selectMCPSection(page: Page, mobile: boolean) {
  if (mobile) {
    await page.getByRole('combobox', { name: 'Settings', exact: true }).click()
    await page.getByRole('option', { name: 'MCP', exact: true }).click()
  } else {
    await page.getByTestId('settings-section-mcp').click()
  }
}

// The desktop width is tests/app/settings/mcp-forms.test.ts; the phone's section picker needs a
// real narrow viewport.
for (const viewport of [{ width: 390, height: 844 }]) {
  test(`MCP settings separate access controls and discard cancelled drafts at ${viewport.width}px`, async ({
    page
  }) => {
    await page.setViewportSize(viewport)
    await page.goto('/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
    await selectMCPSection(page, viewport.width < 640)
    await expect(page.getByRole('heading', { name: 'Local server', exact: true })).toBeVisible()
    await page.getByTestId('settings-mcp-tool-access').click()
    const search = page.getByRole('searchbox', { name: 'Search tools' })
    await search.fill('no-such-mcp-tool')
    await expect(page.getByText('No tools match your search.', { exact: true })).toBeVisible()
    // The tool list opens over the MCP page; its breadcrumb leads back.
    await page.getByTestId('settings-editor-back').click()
    const access = page.getByRole('combobox', { name: 'Browser agent access' })
    await expect(access).toHaveText('Off')
    await access.click()
    await page.getByRole('option', { name: 'Inspect', exact: true }).click()
    await expect(
      page.getByText('Agents can inspect the document but cannot change it.', { exact: true })
    ).toBeVisible()
    await page.getByRole('button', { name: 'Add connection', exact: true }).click()
    await expect(page.getByText('Enable in the AI chat', { exact: true })).toBeVisible()
    await expect(page.getByText('Use bearer authentication', { exact: true })).toBeVisible()
    await page.getByRole('switch', { name: 'Use bearer authentication' }).click()
    await page.getByLabel('Bearer token', { exact: true }).fill('test-only-discarded-token')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByRole('button', { name: 'Add connection', exact: true }).click()
    await page.getByRole('switch', { name: 'Use bearer authentication' }).click()
    await expect(page.getByLabel('Bearer token', { exact: true })).toHaveValue('')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByTestId('app-settings-done').click()
    await page.reload()
    await canvas.waitForInit()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
    await selectMCPSection(page, viewport.width < 640)
    await expect(access).toHaveText('Inspect')
  })
}
