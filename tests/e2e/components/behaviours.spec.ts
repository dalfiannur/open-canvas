import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import {
  addSwitchBehaviour,
  createSwitch,
  island,
  startPreview
} from '#tests/helpers/components/behaviour/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers')

// The controls' behaviour runs in `tests/app/islands/behaviours.test.ts`; what stays here needs
// the page's pixels or its drawing loop.
test('a Switch island draws its On state in preview', async () => {
  const ids = await createSwitch(editor.page)
  await editor.canvas.waitForRender()
  await addSwitchBehaviour(editor.page)

  await startPreview(editor.page)
  await island(editor.page, ids.instanceId).getByRole('switch').click()
  await editor.page.mouse.move(4, 400)
  await expect(island(editor.page, ids.instanceId)).toHaveScreenshot('switch-island-on.png')
})

test('preview islands move with the frames the canvas draws, not ahead of them', async () => {
  const ids = await createSwitch(editor.page, { nested: true })
  await editor.canvas.waitForRender()
  await addSwitchBehaviour(editor.page)
  await startPreview(editor.page)
  await expect(island(editor.page, ids.islandId).getByRole('switch')).toBeVisible()

  const layer = editor.page.getByTestId('play-islands').locator(':scope > div')
  const placed = await layer.evaluate((element) => element.style.transform)
  // Hold the canvas's drawing, as a slow frame does, and move the view meanwhile.
  const held = await editor.page.evaluateHandle(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const preparation = store.preparationController.begin({
      kind: 'document-open',
      phase: 'materializing'
    })
    store.pan(80, 40)
    return preparation
  })
  try {
    await editor.page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        })
    )
    expect(await layer.evaluate((element) => element.style.transform)).toBe(placed)

    // Drawing resumes: the islands follow the pan, which the canvas has now drawn.
    await held.evaluate((preparation) => preparation.complete())
    await expect.poll(() => layer.evaluate((element) => element.style.transform)).not.toBe(placed)
  } finally {
    // Never leave the canvas held for later tests; completing again does nothing.
    await held.evaluate((preparation) => preparation.complete())
    await held.dispose()
  }
  await editor.page.keyboard.press('Escape')
})
