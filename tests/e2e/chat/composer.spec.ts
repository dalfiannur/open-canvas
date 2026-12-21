import { expect, test } from '#tests/helpers/chat/fixture'

test('composer grows with multiline input', async ({ configuredChat: chat }) => {
  await chat.input.fill('First line')
  const initialHeight = (await chat.input.boundingBox())?.height ?? 0
  await chat.input.fill(Array.from({ length: 8 }, (_, index) => `Line ${index + 1}`).join('\n'))
  await expect
    .poll(async () => (await chat.input.boundingBox())?.height ?? 0)
    .toBeGreaterThan(initialHeight)
})
