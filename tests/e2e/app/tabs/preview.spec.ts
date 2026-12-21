import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const ctx = useEditorSetup('/?test')

// When the card shows and follows along the tabs is in tests/app/tabs/tab-preview.test.ts; the
// cover it draws from the live canvas is checked here.
test('a document tab previews the cover its canvas drew', async () => {
  const { page, canvas } = ctx
  await canvas.drawRect(200, 200, 300, 200)
  await page.getByTestId('tabbar-new').click()
  await page.getByRole('button', { name: 'Design', exact: true }).click()

  const items = page.locator('[data-slot="tab-item"]')
  await expect(items).toHaveCount(2)
  const card = page.getByTestId('tabbar-preview')

  // The drawn document left the front, so its card shows the cover it drew then and its edit.
  await items.nth(0).hover()
  await expect(card.locator('img')).toBeVisible()
  await expect(card.locator('[data-slot="metadata"]')).not.toBeEmpty()
})
