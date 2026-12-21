import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as GridScenes from '#tests/helpers/canvas/layout-grids/scene'
import { pageScene, waitForSettledScene } from '#tests/helpers/canvas/page-scene'

// Shift+G and the View menu's check are covered by tests/app/editor/canvas/view-toggles.test.ts, which
// also covers a guide dragged while it is hidden; what the canvas draws is checked here.
const editor = useEditorSetupWithClear('/?test')

test('layout guides follow a clipped frame and draw over the artwork in front of them', async () => {
  const { page, canvas } = editor
  await pageScene<typeof GridScenes>(
    () => page,
    '/tests/helpers/canvas/layout-grids/scene.ts'
  ).build('clippedGrid')
  await canvas.setView({ zoom: 1, panX: 0, panY: 0 })
  await page.mouse.move(0, 0)
  await waitForSettledScene(page)
  const shot = () => canvas.screenshotCanvasRegion(260, 200)
  const shown = await shot()
  expect(shown).toMatchSnapshot('clipped-layout-grid.png')
  await page.keyboard.press('Shift+g')
  await canvas.waitForRender()
  expect(await shot()).not.toEqual(shown)

  await page.getByRole('menuitem', { name: 'View', exact: true }).click()
  const toggle = page.getByRole('menuitemcheckbox', { name: /Layout guides/i })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await page.keyboard.press('Escape')
  await page.mouse.move(0, 0)
  await canvas.waitForRender()
  expect(await shot()).toEqual(shown)
  canvas.assertNoErrors()
})
