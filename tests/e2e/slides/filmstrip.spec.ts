import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { deckDriver } from '#tests/helpers/canvas/deck-driver'

const editor = useEditorSetup()
const deck = deckDriver(() => editor.page)

test.afterEach(() => deck.close())

const rows = () => editor.page.getByTestId('slides-panel').getByRole('treeitem')

test('dragging a slide in the filmstrip moves it after the slide it is dropped on', async () => {
  const ids = await deck.open([3])
  await rows()
    .first()
    .dragTo(rows().nth(2), { targetPosition: { x: 40, y: 50 } })
  const order = await deck.order()
  expect(order).toEqual([[ids[1], ids[2], ids[0]]])
})
