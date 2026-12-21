import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { deckDriver } from '#tests/helpers/canvas/deck-driver'

const editor = useEditorSetup()
const deck = deckDriver(() => editor.page)

test.afterEach(async () => {
  await editor.page.getByTestId('properties-tab-design').click()
  await deck.close()
})

test('Play runs the build on the canvas and turns into Stop while it plays', async () => {
  const [first] = await deck.open([1])
  await deck.addAnimatedBox(first, 'One')
  await deck.show(first)
  await editor.page.getByTestId('properties-tab-animate').click()
  await editor.page.getByTestId('animate-play').click()
  await expect(editor.page.getByTestId('animate-stop')).toBeVisible()
  await editor.page.getByTestId('animate-stop').click()
  await expect(editor.page.getByTestId('animate-play')).toBeVisible()
  expect(await deck.buildPreviewPlaying()).toBe(false)
})
