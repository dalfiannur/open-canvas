import { expect, test } from '#tests/helpers/chat/fixture'

test('opening a tool call at the bottom keeps it in place instead of following', async ({
  configuredChat: chat,
  page
}) => {
  await chat.submit(Array.from({ length: 60 }, (_, i) => `Context line ${i}`).join('\n'))
  await chat.submit('Create a frame')
  const trigger = chat.assistantMessage().getByRole('button', { name: /^Done Create Shape\b/ })
  await expect(trigger).toBeVisible()
  // The reply has finished, as regenerating it is offered only then, and the transcript has
  // followed it to the bottom, so nothing else moves the header while the card opens.
  await expect(chat.assistantMessage().getByTestId('chat-regenerate')).toBeVisible()
  const viewport = page
    .locator('[data-reka-scroll-area-viewport]')
    .filter({ has: chat.assistantMessage() })
  await expect
    .poll(() =>
      viewport.evaluate(
        (element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 2
      )
    )
    .toBe(true)
  const top = async () => (await trigger.boundingBox())?.y ?? 0
  const before = await top()

  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  // Sample through the expansion: following would scroll the header up as the card grows.
  for (let frame = 0; frame < 10; frame++) {
    expect(Math.abs((await top()) - before)).toBeLessThan(2)
    await page.evaluate(() => new Promise(requestAnimationFrame))
  }
})

test('scrolling back to the bottom resumes following new output', async ({
  configuredChat: chat,
  page
}) => {
  await chat.submit('Paused stream')
  await expect(chat.assistantMessage()).toContainText('Line 39')
  const viewport = page
    .locator('[data-reka-scroll-area-viewport]')
    .filter({ has: chat.assistantMessage() })
  const atBottom = () =>
    viewport.evaluate((element) => {
      return element.scrollTop + element.clientHeight >= element.scrollHeight - 2
    })
  const box = await viewport.boundingBox()
  if (!box) throw new Error('Expected the transcript to be visible')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

  await page.mouse.wheel(0, -400)
  await expect.poll(atBottom).toBe(false)
  await page.mouse.wheel(0, 100_000)
  await expect.poll(atBottom).toBe(true)
  // A further tick at the bottom scrolls nothing and must not stop following.
  await page.mouse.wheel(0, 200)
  await page.evaluate(() => window.dispatchEvent(new Event('mock-chat-continue')))

  await expect(chat.assistantMessage()).toContainText('Line 79')
  await expect.poll(atBottom).toBe(true)
})

test('scrolling up a reply that fits does not stop following', async ({
  configuredChat: chat,
  page
}) => {
  await chat.submit('Paused short stream')
  await expect(chat.assistantMessage()).toContainText('Line 1')
  const viewport = page
    .locator('[data-reka-scroll-area-viewport]')
    .filter({ has: chat.assistantMessage() })
  const box = await viewport.boundingBox()
  if (!box) throw new Error('Expected the transcript to be visible')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

  // Nothing is above the reply yet, so the wheel cannot move the transcript.
  await page.mouse.wheel(0, -400)
  await page.evaluate(() => window.dispatchEvent(new Event('mock-chat-continue')))

  await expect(chat.assistantMessage()).toContainText('Line 41')
  await expect
    .poll(() =>
      viewport.evaluate(
        (element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 2
      )
    )
    .toBe(true)
})
