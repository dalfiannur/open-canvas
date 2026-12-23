import type * as ThemeModule from '@/app/shell/theme'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { pageModule } from '#tests/helpers/runner/browser/handle'

const editor = useEditorSetup('/?test&no-chrome&no-rulers')

// The overlay's stages, progress and texts are checked in tests/app/editor/preparation.
test('draws the loading brand mark in both appearances', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.preparationController.begin({
      kind: 'document-open',
      phase: 'resolving-fonts',
      subject: 'example.fig'
    })
  })

  const loader = editor.page.getByTestId('canvas-loading')
  await expect(loader).toBeVisible()
  for (const appearance of ['light', 'dark'] as const) {
    const themeModule = await pageModule<typeof ThemeModule>(editor.page, '/src/app/shell/theme.ts')
    await themeModule.evaluate(async (module, appearance) => {
      module.useAppTheme().setTheme(appearance)
    }, appearance)
    await expect(loader.locator('img')).toHaveScreenshot(`loading-brand-${appearance}.png`, {
      maxDiffPixels: 0,
      threshold: 0.1
    })
  }

  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) return
    store.preparationController.dispose()
  })
})
