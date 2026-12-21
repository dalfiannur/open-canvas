import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

async function openSection(page: Page, name: string, phone: boolean) {
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  if (phone) {
    await page.getByRole('combobox', { name: 'Settings', exact: true }).click()
    await page.getByRole('option', { name, exact: true }).click()
  } else await page.getByRole('tab', { name, exact: true }).click()
}

// The lists' independence and Reset are tests/app/settings/tool-access.test.ts; what survives a
// page reload needs the browser's own storage, and the phone's section picker a real viewport.
for (const width of [1280, 390]) {
  test(`the AI's tool access and MCP's survive a reload at ${width}px`, async ({ page }) => {
    const phone = width < 640
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    const search = page.getByRole('searchbox', { name: 'Search tools' })
    const create = page.getByRole('switch', { name: 'convert_to_components', exact: true })

    await openSection(page, 'Tool access', phone)
    await search.fill('convert_to_components')
    await create.click()
    await page.keyboard.press('Escape')

    await openSection(page, 'MCP', phone)
    await page.getByTestId('settings-mcp-tool-access').click()
    await search.fill('convert_to_components')
    await create.click()
    await page.keyboard.press('Escape')

    await page.reload()
    await canvas.waitForInit()
    await openSection(page, 'Tool access', phone)
    await search.fill('convert_to_components')
    await expect(create).toHaveAttribute('data-state', 'checked')
    await page.keyboard.press('Escape')

    await openSection(page, 'MCP', phone)
    await page.getByTestId('settings-mcp-tool-access').click()
    await search.fill('convert_to_components')
    await expect(create).toHaveAttribute('data-state', 'unchecked')
  })
}
