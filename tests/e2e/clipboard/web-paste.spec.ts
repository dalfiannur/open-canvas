import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

// What a browser's layout decides: pasting HTML as layers lays it out, which the component tests
// (tests/app/editor/clipboard/paste/web.test.ts) cannot. Pasting as text is tested there.
const editor = useEditorSetup()

const WEB_HTML =
  '<h2 style="font-size: 32px; font-weight: 700">Design without lock-in</h2>' +
  '<p>Open files and <a href="https://openpencil.dev">an editor</a>.</p>' +
  '<div style="display: flex; gap: 8px"><span style="background-color: rgb(37, 99, 235); padding: 8px 12px">Get started</span></div>'
const WEB_TEXT = 'Design without lock-in\nOpen files and an editor.\nGet started'
const SOURCE =
  '<div style="display: flex; padding: 12px; background-color: rgb(238, 238, 255)"><button>Get started</button></div>'

test.beforeEach(async () => {
  await editor.canvas.clearCanvas()
})

type Layer = { type: string; text: string; links: string[]; children: Layer[] }

function pageLayers() {
  return editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const describe = (id: string): Layer => {
      const node = store.graph.getNode(id)
      if (!node) throw new Error(`Missing layer ${id}`)
      return {
        type: node.type,
        text: node.text,
        links: node.styleRuns.flatMap((run) =>
          run.style.hyperlink ? [run.style.hyperlink.value] : []
        ),
        children: node.childIds.map(describe)
      }
    }
    return store.graph.getChildren(store.state.currentPageId).map((node) => describe(node.id))
  })
}

function texts(layers: Layer[]): string[] {
  return layers.flatMap((layer) => [
    ...(layer.type === 'TEXT' ? [layer.text] : []),
    ...texts(layer.children)
  ])
}

/** The notices on screen, and the one offering to paste as layers, found by role, not copy. */
const toasts = () => editor.page.locator('[data-slot="toast"]')
const layersOffer = () => toasts().getByRole('button', { name: 'Paste as layers' })

async function paste(data: Record<string, string>) {
  await editor.page.evaluate((entries) => {
    const transfer = new DataTransfer()
    for (const [type, value] of Object.entries(entries)) transfer.setData(type, value)
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
    )
  }, data)
}

test('the notice of a pasted web page pastes it as layers', async () => {
  await paste({ 'text/html': WEB_HTML, 'text/plain': WEB_TEXT })
  await layersOffer().click()

  await expect
    .poll(async () => texts(await pageLayers()))
    .toEqual(['Design without lock-in', 'Open files and an editor.', 'Get started'])
  expect((await pageLayers()).some((layer) => layer.type === 'FRAME')).toBe(true)

  // The text paste was taken back, so one undo removes the layers and leaves nothing.
  await editor.page.keyboard.press('ControlOrMeta+KeyZ')
  await expect.poll(pageLayers).toEqual([])
})

test('a laid-out copy without text pastes as layers at once', async () => {
  await paste({
    'text/html':
      '<div style="width: 120px; height: 40px; background-color: rgb(37, 99, 235)"></div>'
  })

  await expect.poll(async () => (await pageLayers()).map((layer) => layer.type)).toEqual(['FRAME'])
  await expect(toasts()).toHaveCount(0)
})

test('the notice keeps the text when the HTML shows nothing', async () => {
  const hidden = '<div style="display: none"><b>Hidden</b></div>'
  await paste({ 'text/plain': hidden })
  await expect.poll(async () => (await pageLayers())[0]?.text).toBe(hidden)

  await layersOffer().click()

  // The notice gives way to one that only reports, and the text stays.
  await expect(layersOffer()).toHaveCount(0)
  await expect(toasts()).toHaveCount(1)
  // A report, not the failure path, which shows an error.
  await expect(toasts()).toHaveAttribute('data-tone', 'default')
  expect((await pageLayers()).map((layer) => layer.text)).toEqual([hidden])
})

test('the notice of HTML source copied as text pastes it as layers', async () => {
  // Editors put a highlighted rendering of the code beside it; the layers come from the code.
  await paste({
    'text/plain': SOURCE,
    'text/html': `<pre><span style="color: red">${SOURCE}</span></pre>`
  })

  await layersOffer().click()

  await expect.poll(async () => texts(await pageLayers())).toEqual(['Get started'])
})
