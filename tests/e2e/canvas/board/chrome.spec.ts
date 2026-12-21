import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { boardDriver } from '#tests/helpers/canvas/board-driver'
import { stickyDriver } from '#tests/helpers/canvas/sticky-driver'

const editor = useEditorSetupWithClear()
const board = boardDriver(() => editor.page)
const sticky = stickyDriver(() => editor.page)

test.beforeEach(async () => {
  await editor.page.keyboard.press('Escape')
  await board.open()
  await sticky.showOrigin()
})

test.afterEach(() => board.close())

// The panels a board hides and the chat that floats in their place are the workspace's layout,
// which only a window lays out. The toolbar, the menus and the note's controls are covered by
// tests/app/board.
test('a board opens on the canvas and its tools, with the panels one click away', async () => {
  await expect(editor.page.getByTestId('editor-show-ui')).toBeVisible()
  await expect(editor.page.getByTestId('toolbar')).toBeVisible()
  await expect(editor.page.getByRole('region', { name: 'Sticky note' })).toHaveCount(0)
})

test('the AI chat floats over the canvas alone', async () => {
  await editor.page.getByTestId('editor-toggle-chat').click()
  await expect(editor.page.getByTestId('floating-chat')).toBeVisible()
  await editor.page.getByTestId('floating-chat-close').click()
  await expect(editor.page.getByTestId('floating-chat')).toHaveCount(0)
})
