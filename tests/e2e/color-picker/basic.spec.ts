import type { Page } from '@playwright/test'

import { expect, test, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

let page: Page
let canvas: CanvasHelper

test.describe.configure({ mode: 'serial' })

test.beforeAll(async ({ browser }) => {
  page = await openPage(browser)
  await page.goto('/?test')
  canvas = new CanvasHelper(page)
  await canvas.waitForInit()
})

test.afterAll(async () => {
  await page.close()
})

async function getSelectedFill() {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const id = [...store.state.selectedIds][0]
    if (!id) return null
    const node = store.graph.getNode(id)
    return node?.fills?.[0] ?? null
  })
}

async function openFillPicker() {
  const solidTab = page.getByTestId('fill-picker-tab-solid')
  if (await solidTab.isVisible().catch(() => false)) return
  const swatch = page.getByTestId('fill-picker-swatch').first()
  await swatch.click()
  await expect(solidTab).toBeVisible()
}

// Slider, format, gradient-stop, OkHCL and nested-picker undo behaviour is in
// tests/app/color-picker/basic.test.ts; what stays here needs the real layout and pointer hit-testing
// of the picker (an outside press while a list is open is Reka's own dismissal, inert under happy-dom).

test('switching paint types keeps the tab row where it was', async () => {
  // Tall enough for every type to fit below the swatch, the image's adjustments included; one that
  // does not is shifted up to fit.
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: viewport?.width ?? 1280, height: 1200 })
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await canvas.waitForRender()
  await openFillPicker()
  // Measured once the picker has finished scaling in.
  await page
    .getByTestId('fill-picker-tab-solid')
    .evaluate((tab) =>
      Promise.all(
        (tab.closest('[data-picker-content]')?.getAnimations() ?? []).map((a) => a.finished)
      )
    )
  const tabRow = async () => {
    const box = await page.getByTestId('fill-picker-tab-solid').boundingBox()
    if (!box) throw new Error('Missing paint type tabs')
    return box.y
  }
  const at = await tabRow()

  // Each type is a different height; the picker opened for Solid keeps its top for the others.
  for (const type of ['image', 'shader', 'solid']) {
    await page.getByTestId(`fill-picker-tab-${type}`).click()
    await expect(page.getByTestId(`fill-picker-tab-${type}`)).toHaveAttribute('data-active', 'true')
    expect(await tabRow()).toBeCloseTo(at, 0)
  }
  if (viewport) await page.setViewportSize(viewport)
})

test('a gradient stop’s colour opens a picker beside this one, bottoms aligned', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await canvas.waitForRender()
  await openFillPicker()
  await page.getByTestId('fill-picker-tab-gradient').click()
  await expect(page.getByTestId('color-slider-hue')).toHaveCount(0)
  const picker = page.locator('[data-picker-content]')
  await picker.first().getByRole('button', { name: 'Edit color' }).last().click()
  await expect(picker).toHaveCount(2)
  // Measured once the stop's picker has finished scaling in.
  await picker
    .last()
    .evaluate((element) =>
      Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished))
    )
  const [outer, stop] = await Promise.all([
    picker.first().boundingBox(),
    picker.last().boundingBox()
  ])
  if (!outer || !stop) throw new Error('Missing pickers')
  expect(stop.x + stop.width).toBeLessThanOrEqual(outer.x)
  // Their bottom edges line up, as Figma's do, whichever stop opened it.
  expect(stop.y + stop.height).toBeCloseTo(outer.y + outer.height, 0)
})

test('a press in the picker while a list in it is open closes only the list', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await canvas.waitForRender()
  await openFillPicker()
  await page.getByTestId('color-format-select').click()
  const list = page.getByRole('listbox')
  await expect(list).toBeVisible()
  // Pressed once the list has finished opening, as a person would.
  await list.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished))
  )

  // Over the canvas, which takes context-menu presses, the press must not reach it.
  const picker = page.locator('[data-picker-content]')
  const box = await picker.boundingBox()
  if (!box) throw new Error('Missing picker')
  await page.mouse.click(box.x + box.width - 24, box.y + 24)

  await expect(page.getByRole('option')).toHaveCount(0)
  await expect(picker).toBeVisible()
  expect(await getSelectedFill()).not.toBeNull()
})
