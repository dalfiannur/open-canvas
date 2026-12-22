import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { createPopover, island, startPreview } from '#tests/helpers/components/behaviour/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers')

test.afterEach(async () => {
  await editor.page.keyboard.press('Escape')
})

// The rest of the overlays' semantics run in `tests/app/islands/overlays.test.ts`; a press
// outside an overlay is the window's, which only a real page delivers to its listener.
test('a popover closes on a press outside it', async () => {
  const { frameId } = await createPopover(editor.page)
  await editor.canvas.waitForRender()
  await startPreview(editor.page)
  const screen = island(editor.page, frameId)
  const trigger = screen.locator('[aria-haspopup]')
  const apple = screen.getByText('Apple')
  await expect(apple).toBeHidden()
  await trigger.click()
  await expect(apple).toBeVisible()
  // The frame around it, away from the trigger and the content.
  await screen.click({ position: { x: 380, y: 220 } })
  await expect(apple).toBeHidden()
})
