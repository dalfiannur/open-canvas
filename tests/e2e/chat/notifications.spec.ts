import { expect, test as chatTest } from '#tests/helpers/chat/fixture'
import {
  recordNotifications,
  setWindowFocus,
  shownNotifications,
  turnOnNotification
} from '#tests/helpers/notifications'

/** Chats on a page whose notifications are recorded instead of shown. */
const test = chatTest.extend({
  page: async ({ page }, use) => {
    await recordNotifications(page)
    await use(page)
  }
})

// What a notification says and what clicking it shows are tested in tests/app/ai/chat/notifications.test.ts;
// these two need the window's real focus, which the page reports.

test('coming back to the window closes the notifications about a chat in view', async ({
  configuredChat: chat,
  page
}) => {
  await setWindowFocus(page, false)
  await turnOnNotification(page, 'A reply finished')
  await chat.submit('Answer in multiple parts')
  await expect.poll(() => shownNotifications(page)).toHaveLength(1)

  await setWindowFocus(page, true)
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.closedNotifications))
    .toBe('1')
})

test('a failed reply does not notify while its chat is in view', async ({
  configuredChat: chat,
  page
}) => {
  await turnOnNotification(page, 'A reply failed')
  const failure = page.locator('[data-slot="toast"]').filter({ hasText: 'invalid or expired' })

  await setWindowFocus(page, true)
  await chat.submit('Use the expired key')
  await expect(failure).toBeVisible()
  expect(await shownNotifications(page)).toEqual([])
})
