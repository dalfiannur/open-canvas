import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

// Completion and the variables list are tests/app/settings/prompts.test.ts; where the list opens
// needs real layout.
test('the completion list opens without pushing the prompt out of view', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  await page.getByRole('tab', { name: 'Prompts', exact: true }).click()
  await page.getByRole('textbox', { name: 'Chat titles', exact: true }).focus()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('{{ re')
  await expect(
    page.getByRole('listbox').getByRole('option').filter({ hasText: 'request' })
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Chat titles', exact: true })).toBeInViewport()
})
