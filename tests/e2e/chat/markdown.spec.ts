import type * as ThemeModule from '@/app/shell/theme'

import { expect, test } from '#tests/helpers/chat/fixture'
import { pageModule } from '#tests/helpers/runner/browser/handle'

test('code blocks follow light and dark themes', async ({ configuredChat: chat }) => {
  await chat.submit('Show a code block')
  const code = chat.assistantMessage().locator('.shiki').first()
  await expect(code).toHaveCSS('background-color', 'rgb(30, 30, 30)')
  await expect(code.locator('span').filter({ hasText: 'const' }).first()).not.toHaveCSS(
    'color',
    'rgb(240, 240, 240)'
  )

  const themeModule = await pageModule<typeof ThemeModule>(chat.page, '/src/app/shell/theme.ts')
  await themeModule.evaluate(async (themeModule) => {
    themeModule.useAppTheme().setTheme('light')
  })
  await chat.page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  await expect(code).toHaveCSS('background-color', 'rgb(255, 255, 255)')
})

test('table cells read as part of the reply', async ({ configuredChat: chat }) => {
  await chat.submit('Show a markdown table')
  const cell = chat.assistantMessage().getByRole('cell', { name: 'Hover', exact: true })
  await expect(cell).toHaveCSS('font-weight', '400')
  await expect(cell).toHaveCSS('font-size', '11px')
})
