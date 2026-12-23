import {
  allowAppBoot,
  APP_BOOT_TIMEOUT_MS,
  expect,
  test,
  useEditorSetup,
  withHeldClock
} from '#tests/e2e/fixtures'
import { deckDriver } from '#tests/helpers/canvas/deck-driver'
import {
  createSwitch,
  island,
  setSwitchBehaviour
} from '#tests/helpers/components/behaviour/behaviours'

const editor = useEditorSetup('/?test', { clock: true })
const deck = deckDriver(() => editor.page)

test.afterEach(async () => {
  await deck.stopPresenting()
  await deck.close()
})

/** The slide on show and the steps of its build played. */
async function where() {
  const status = await deck.presentation()
  return status && { index: status.index, played: status.played }
}

test('a live control is laid out where its slide has the layer while the deck is presented', async () => {
  const [first] = await deck.open([1])
  const ids = await createSwitch(editor.page)
  await setSwitchBehaviour(editor.page, ids.setId)
  await deck.placeOnSlide(ids.instanceId, first, 400, 300)
  await deck.present(first)
  const control = island(editor.page, ids.instanceId).getByRole('switch')
  await expect(control).toHaveAttribute('aria-checked', 'false')
  // It shows where the slide has the layer, the slide as large as fits in the middle.
  const area = await editor.page.getByTestId('slide-islands').boundingBox()
  const box = await control.boundingBox()
  if (!area || !box) throw new Error('Expected the islands and the control to be shown')
  const scale = Math.min(area.width / 1920, area.height / 1080)
  expect(box.x).toBeCloseTo(area.x + (area.width - 1920 * scale) / 2 + 400 * scale, 0)
  expect(box.y).toBeCloseTo(area.y + (area.height - 1080 * scale) / 2 + 300 * scale, 0)
})

test("the presenter's window shows the notes and moves the deck", async () => {
  const [first] = await deck.open([2])
  await deck.setNotes(first, 'Open with the numbers')
  await deck.select([first])
  await editor.page.getByTestId('slides-present').click()
  const [presenter] = await Promise.all([
    editor.page.context().waitForEvent('page'),
    editor.page.getByTestId('slides-present-notes').click()
  ])
  await expect(presenter.getByTestId('presenter-counter')).toHaveText('1 of 2')
  await expect(presenter.getByTestId('presenter-notes')).toHaveText('Open with the numbers')
  await presenter.keyboard.press('ArrowRight')
  await expect.poll(where).toEqual({ index: 1, played: 0 })
  await expect(presenter.getByTestId('presenter-counter')).toHaveText('2 of 2')
  await presenter.keyboard.press('Escape')
  await expect(editor.page.getByTestId('slides-presentation')).toBeHidden()
  await expect(presenter.getByText('The presentation has ended')).toBeVisible()
  await presenter.close()
})

test("the presenter's window shows each slide's text", async () => {
  const [first] = await deck.open([2])
  await deck.addText(first, 'Hello')
  await deck.select([first])
  await editor.page.getByTestId('slides-present').click()
  const [presenter] = await Promise.all([
    editor.page.context().waitForEvent('page'),
    editor.page.getByTestId('slides-present-notes').click()
  ])
  const picture = presenter.getByTestId('presenter-current')
  // The presenter's window starts an editor of its own.
  allowAppBoot()
  await expect(picture).toBeVisible({ timeout: APP_BOOT_TIMEOUT_MS })
  // The slide is white but for its text: without the text, no pixel of its picture is dark.
  const darkPixels = await picture.evaluate(async (image: HTMLImageElement) => {
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No 2D context')
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    let dark = 0
    for (let at = 0; at < data.length; at += 4) if (data[at] < 64) dark++
    return dark
  })
  expect(darkPixels).toBeGreaterThan(0)
  await presenter.close()
})

test('a design has no Present button; only decks present', async () => {
  await expect(editor.page.getByTestId('editor-start-preview')).toBeVisible()
  await expect(editor.page.getByTestId('slides-present')).toHaveCount(0)
})

test("a live control's layers play the slide's timeline at the moment the deck draws", async () => {
  const [first] = await deck.open([1])
  const ids = await createSwitch(editor.page, { nested: true })
  await setSwitchBehaviour(editor.page, ids.setId)
  await deck.placeOnSlide(ids.islandId, first, 400, 300)
  await deck.addFadingGlow(ids.islandId)
  await deck.present(first)
  await expect(island(editor.page, ids.islandId).getByRole('switch')).toBeVisible()
  // Where the glow's track is at a time on the 2 s loop.
  const drawn = (time: number) => {
    const t = time % 2
    if (t >= 1) return 1
    return t < 0.5 ? 1 - t / 0.5 : (t - 0.5) / 0.5
  }
  let lowest = Infinity
  let highest = -Infinity
  await withHeldClock(editor.page, async () => {
    // Samples over more than a whole loop, so the fade is among them wherever they start.
    for (let i = 0; i < 26; i++) {
      // One step to the next moment, drawn once, rather than every frame between.
      await editor.page.clock.fastForward(90)
      const { time, opacity } = await deck.islandLayerAt(ids.islandId, 'Glow')
      expect(time).not.toBeNull()
      expect(opacity).not.toBeNull()
      // The clock stands still, so the layer shows the timeline's time; allow one frame of it.
      expect.soft(Math.abs((opacity ?? 0) - drawn(time ?? 0))).toBeLessThan(0.04)
      lowest = Math.min(lowest, opacity ?? 0)
      highest = Math.max(highest, opacity ?? 0)
    }
  })
  expect(highest - lowest).toBeGreaterThan(0.3)
})
