import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const editor = useEditorSetup()

// The rest of the Comment tool is tested in `tests/app/comments`: the properties panel that swaps
// for the list loads a worker module the unit runner cannot.
test('C picks the Comment tool, which turns the sidebar into the comments list', async () => {
  const list = editor.page.locator('[data-slot="comments-panel"]')
  await editor.page.keyboard.press('KeyC')
  await expect(list).toBeVisible()

  await editor.page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
})
