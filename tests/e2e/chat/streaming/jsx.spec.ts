import { CanvasHelper } from '#tests/helpers/canvas'
import { expect, test } from '#tests/helpers/chat/fixture'
import { previewKey, setupCanvas } from '#tests/helpers/chat/render-preview'
import { installRenderStream } from '#tests/helpers/chat/render-stream'

const opening =
  '<Frame name="Streaming card" w={280} h={180} bg="#20242f" flex="col" p={20} gap={12} rounded={16}><Text size={24} color="#ffffff">Streaming'
const closing = ' preview</Text><Rect w={240} h={36} bg="#9747ff" rounded={8}/></Frame>'
const scenario = {
  jsx: opening + closing,
  placement: { x: 80, y: 80 },
  pauseAfter: ['>Streaming', '</Frame>']
}

// The streaming state (no document mutations, one commit with undo, replace_id, cancel and error
// cleanup, the agent's cursor) is tested in tests/app/ai/preview/jsx-streaming.test.ts.
test('draws the streamed JSX on the canvas as it is written', async ({ configuredChat: chat }) => {
  await setupCanvas(chat.page)
  const stream = await installRenderStream(chat.page, scenario)
  try {
    await chat.submit('Render a card')
    await expect.poll(() => stream.evaluate((s) => s.ready())).toBe(true)
    await stream.evaluate((s) => s.advance())
    await expect.poll(() => previewKey(chat.page)).not.toBe('')
    const canvas = new CanvasHelper(chat.page)
    await canvas.waitForRender()
    expect(await canvas.screenshotCanvasRegion(640, 400)).toMatchSnapshot(
      'jsx-streaming-open-text.png'
    )
    const first = await previewKey(chat.page)
    await stream.evaluate((s) => s.advance())
    await expect.poll(() => previewKey(chat.page)).not.toBe(first)
    await canvas.waitForRender()
    expect(await canvas.screenshotCanvasRegion(640, 400)).toMatchSnapshot(
      'jsx-streaming-complete-preview.png'
    )
    await chat.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Editor unavailable')
      store.state.panX = 30
      store.state.panY = 20
      store.state.zoom = 0.75
      store.requestRepaint()
    })
    await canvas.waitForRender()
    expect(await canvas.screenshotCanvasRegion(640, 400)).toMatchSnapshot(
      'jsx-streaming-zoomed-preview.png'
    )
    await stream.evaluate((s) => s.complete())
    await expect(chat.assistantMessage()).toContainText('Rendered.')
  } finally {
    await stream.evaluate((s) => s.dispose())
    await stream.dispose()
  }
})
