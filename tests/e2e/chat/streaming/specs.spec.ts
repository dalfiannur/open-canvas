import { CanvasHelper } from '#tests/helpers/canvas'
import { expect, test } from '#tests/helpers/chat/fixture'
import { previewKey, setupCanvas } from '#tests/helpers/chat/render-preview'
import { installRenderStream } from '#tests/helpers/chat/render-stream'

const markdown =
  '# Streaming spec\n\nThe first paragraph streams **in place** as the model writes it.\n\n' +
  '- One\n- Two\n- Three'

// The streaming and placement state of create_spec, set_spec and <Spec> is tested in
// tests/app/ai/preview/spec-streaming.test.ts.
test('draws the Markdown written so far of a <Spec> on the canvas', async ({
  configuredChat: chat
}) => {
  await setupCanvas(chat.page)
  const stream = await installRenderStream(chat.page, {
    jsx: `<Spec x={80} y={80} markdown={${JSON.stringify(markdown)}} />`,
    pauseAfter: ['**in place', '- One']
  })
  try {
    await chat.submit('Write a spec')
    await expect.poll(() => stream.evaluate((s) => s.ready())).toBe(true)
    await stream.evaluate((s) => s.advance())
    await expect.poll(() => previewKey(chat.page)).not.toBe('')
    // The Markdown written so far, bold closed: the canvas draws it, not only a preview entry.
    const canvas = new CanvasHelper(chat.page)
    await canvas.waitForRender()
    expect(await canvas.screenshotCanvasRegion(640, 400)).toMatchSnapshot(
      'spec-streaming-partial.png'
    )
    await stream.evaluate((s) => s.complete())
    await expect(chat.assistantMessage()).toContainText('Rendered.')
  } finally {
    await stream.evaluate((s) => s.dispose())
    await stream.dispose()
  }
})
