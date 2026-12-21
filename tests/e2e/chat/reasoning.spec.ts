import { test, expect } from '#tests/helpers/chat/fixture'

// Which preference opens a block, and when it closes, is tested in tests/app/ai/chat/reasoning.test.ts;
// these two need the engine's CSS animations and scrolling.

test.describe('with reduced motion', () => {
  // From the start: switched on as the fixture's Settings dialog fades out, the fade stops short
  // of its end and leaves the dialog's overlay over the chat.
  test.use({ reducedMotion: 'reduce' })

  test('collapsed reasoning respects reduced motion and does not scroll old content to the bottom', async ({
    configuredChat: chat,
    page
  }) => {
    await chat.submit('Show reasoning')
    const trigger = page.locator('[data-slot="chat-reasoning-trigger"]').first()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await chat.submit(Array.from({ length: 60 }, (_, i) => `Follow-up line ${i}`).join('\n'))
    await expect(chat.assistantMessage()).toBeVisible()
    const viewport = page.getByTestId('chat-panel').locator('[data-reka-scroll-area-viewport]')
    await viewport.evaluate((element) => {
      element.scrollTop = 0
    })
    await trigger.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const content = page.locator('[data-slot="chat-reasoning-content"]').first()
    expect(await content.evaluate((element) => getComputedStyle(element).animationName)).toBe(
      'none'
    )
    await expect
      .poll(() =>
        viewport.evaluate(
          (element) => element.scrollHeight - element.scrollTop - element.clientHeight
        )
      )
      .toBeGreaterThan(500)
    expect(await viewport.evaluate((element) => element.scrollTop)).toBeLessThan(30)
    await page.getByRole('button', { name: 'Jump to latest' }).click()
    await expect
      .poll(() =>
        viewport.evaluate(
          (element) => element.scrollHeight - element.scrollTop - element.clientHeight
        )
      )
      .toBeLessThan(3)
  })
})

test('closing reasoning plays the collapsible animation', async ({
  configuredChat: chat,
  page
}) => {
  await chat.openModelSettings()
  await page.getByRole('combobox', { name: 'Reasoning display' }).click()
  await page.getByRole('option', { name: 'Expanded by default', exact: true }).click()
  await page.getByTestId('app-settings-done').click()
  await chat.submit('Show your reasoning')
  const trigger = page.locator('[data-slot="chat-reasoning-trigger"]')
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect
    .poll(() =>
      page
        .locator('[data-slot="chat-reasoning-content"]')
        .evaluate((element) => getComputedStyle(element).animationName)
    )
    .toBe('collapsible-up')
  await expect(page.locator('[data-slot="chat-reasoning-content"]')).toBeHidden()
})
