import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

// What the views and their headers do is covered by tests/app/editor/panes/split-views.test.ts;
// what stays here needs a window to lay them out and drawing surfaces to keep alive.
test.describe('split canvas views', () => {
  test('splits, resizes, and closes independent canvas views', async ({ page }) => {
    await page.goto('/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    await canvas.drawRect(140, 180, 180, 120)

    await page.getByRole('menuitem', { name: 'View', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Split right' }).click()

    const headers = page.locator('[data-slot="canvas-pane-header"]')
    await expect(headers).toHaveCount(2)
    const panes = page.locator('[data-active-pane]')
    await expect(panes).toHaveCount(2)
    await expect(page.locator('canvas[data-ready="1"]')).toHaveCount(4)

    const firstBox = await panes.nth(0).boundingBox()
    const secondBox = await panes.nth(1).boundingBox()
    expect(firstBox?.width).toBeGreaterThan(300)
    expect(secondBox?.width).toBeGreaterThan(300)

    const handle = page.locator('[data-split-id]').first()
    const handleBox = await handle.boundingBox()
    if (!handleBox) throw new Error('Expected split handle')
    await page.mouse.move(handleBox.x, handleBox.y + handleBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(handleBox.x + 100, handleBox.y + handleBox.height / 2)
    await page.mouse.up()

    const resizedFirstBox = await panes.nth(0).boundingBox()
    const resizedSecondBox = await panes.nth(1).boundingBox()
    expect(resizedFirstBox?.width).toBeGreaterThan(firstBox?.width ?? 0)
    expect(resizedSecondBox?.width).toBeLessThan(secondBox?.width ?? Number.POSITIVE_INFINITY)

    await headers.nth(0).getByRole('button', { name: 'Close view' }).click()
    await expect(panes).toHaveCount(1)
    await expect(headers).toHaveCount(0)
    await expect(page.locator('canvas[data-ready="1"]')).toHaveCount(2)
  })

  test('Shift+Cmd+Backslash splits the active view right and keeps the panels', async ({
    page
  }) => {
    await page.goto('/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()

    await page.keyboard.press('ControlOrMeta+Shift+Backslash')
    await expect(page.locator('[data-active-pane]')).toHaveCount(2)
    await expect(page.getByTestId('layers-panel')).toBeVisible()
    canvas.assertNoErrors()
  })

  // Split view keeps the panels, so the play button shows the previewing view as pressed.
  test('the play button follows the preview of the active view', async ({ page }) => {
    await page.goto('/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    await page.keyboard.press('ControlOrMeta+Shift+Backslash')
    const headers = page.locator('[data-slot="canvas-pane-header"]')
    const play = page.getByTestId('editor-start-preview')

    await play.click()
    await expect(play).toHaveAttribute('aria-pressed', 'true')
    await headers.nth(1).getByTestId('pane-leave-preview').click()
    await expect(play).toHaveAttribute('aria-pressed', 'false')

    await play.click()
    await play.click()
    await expect(play).toHaveAttribute('aria-pressed', 'false')
    canvas.assertNoErrors()
  })

  test('keeps both views on screen while the editor UI is hidden', async ({ page }) => {
    await page.goto('/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    await page.getByRole('menuitem', { name: 'View', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Split right' }).click()
    const surfaces = page.locator('canvas[data-ready="1"]')
    await expect(surfaces).toHaveCount(4)
    await surfaces.evaluateAll((elements) => {
      for (const surface of elements) surface.setAttribute('data-test-kept', '')
    })
    const kept = page.locator('canvas[data-ready="1"][data-test-kept]')

    await page.keyboard.press('ControlOrMeta+Backslash')
    await expect(page.getByTestId('layers-panel')).not.toBeVisible()
    await expect(surfaces).toHaveCount(4)
    await expect(kept).toHaveCount(4)

    await page.keyboard.press('ControlOrMeta+Backslash')
    await expect(page.getByTestId('layers-panel')).toBeVisible()
    await expect(surfaces).toHaveCount(4)
    await expect(kept).toHaveCount(4)
    canvas.assertNoErrors()
  })
})
