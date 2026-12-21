import { test, expect } from '#tests/helpers/chat/fixture'

test('the conversation menu opens attached to its trigger', async ({
  configuredChat: chat,
  page
}) => {
  await chat.submit('Create the first dashboard')
  await expect(chat.assistantMessage()).toBeVisible()
  const actions = page.getByRole('button', { name: 'Conversation actions' })
  const triggerBox = await actions.boundingBox()
  await actions.click()
  const menu = page.getByRole('menu')
  // Measure where the menu settles, not a frame of its entrance.
  await menu.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished))
  })
  const menuBox = await menu.boundingBox()
  expect(triggerBox).not.toBeNull()
  expect(menuBox).not.toBeNull()
  if (!triggerBox || !menuBox) throw new Error('Missing menu geometry')
  expect(Math.abs(menuBox.x + menuBox.width - triggerBox.x - triggerBox.width)).toBeLessThan(2)
  expect(Math.abs(menuBox.y - triggerBox.y - triggerBox.height - 6)).toBeLessThan(2)
})
