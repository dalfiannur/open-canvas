import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

// The behaviour of unresolved bindings is covered by tests/app/properties/unresolved-binding.test.ts;
// only how a dark theme paints the unresolved fill needs a real browser.
test.describe('unresolved bindings in dark', () => {
  test.use({
    storageState: async ({ baseURL }, use) => {
      if (!baseURL) throw new Error('Binding tests require a baseURL')
      await use({
        cookies: [],
        origins: [
          {
            origin: new URL(baseURL).origin,
            localStorage: [{ name: 'open-pencil:theme', value: 'dark' }]
          }
        ]
      })
    }
  })

  test('unresolved fill binding in dark', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1200 })
    await page.goto('/?test')
    await new CanvasHelper(page).waitForInit()
    await page.evaluate(() => {
      const editor = window.openPencil?.getStore?.()
      if (!editor) throw new Error('Editor unavailable')
      const id = editor.createShape('TEXT', 100, 100, 240, 80)
      editor.updateNode(id, { text: 'Unavailable variable', fontSize: 24 })
      const collection = editor.graph.createCollection('Typography')
      const color = editor.graph.createVariable('Paint/Unavailable', 'COLOR', collection.id, {
        r: 1,
        g: 0,
        b: 0,
        a: 1
      })
      editor.bindVariable(id, 'fills/0/color', color.id)
      editor.updateVariableValue(color.id, collection.defaultModeId, { aliasId: 'missing-color' })
      editor.select([id])
    })
    const paint = page.getByRole('region', { name: 'Fill', exact: true })
    await expect(paint.locator('[data-slot="pill"][data-unresolved]')).toBeVisible()
    await expect(paint).toHaveScreenshot('unresolved-fill-dark.png')
  })
})
