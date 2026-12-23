import type { Page } from '@playwright/test'

import { test, expect, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

let page: Page
let canvas: CanvasHelper

test.describe.configure({ mode: 'serial' })

test.beforeAll(async ({ browser }) => {
  page = await openPage(browser)
  await page.goto('/?test')
  canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await canvas.clearCanvas()
})

test.afterAll(async () => {
  await page.close()
})

async function createRects() {
  await canvas.clearCanvas()
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.state.snappingPreferences = { geometry: true, objects: true, pixelGrid: false }
    store.createShape('RECTANGLE', 100, 100, 80, 80)
    const b = store.createShape('RECTANGLE', 300, 100, 80, 80)
    store.select([b])
  })
  await canvas.waitForRender()
}

// Snap guide visual tests compare the canvas at a snap position vs a non-snap position
// during the same drag. The snap position produces a guide line overlay; non-snap does not.
// Skipped on Linux CI due to X11 Alt+drag interference and rendering differences.

test('edge snap guide: canvas differs at snap vs non-snap position', async () => {
  test.skip(process.platform === 'linux', 'Snap guide visual tests skipped on Linux CI')

  await createRects()

  const box = await page.getByTestId('canvas-element').boundingBox()
  if (!box) throw new Error('No canvas')

  // Drag near the target's right edge. The moving left edge lands at x=182,
  // then snaps to the target's right edge at x=180.
  await page.mouse.move(box.x + 340, box.y + 140)
  await page.mouse.down()
  await page.mouse.move(box.x + 230, box.y + 140, { steps: 15 })
  const nonSnapShot = await canvas.screenshotCanvas()

  await page.mouse.move(box.x + 222, box.y + 140, { steps: 15 })
  const snapShot = await canvas.screenshotCanvas()

  await page.mouse.up()

  // At snap position the guide line overlay should make the canvas visually different
  expect(
    Buffer.compare(nonSnapShot, snapShot),
    'Canvas should differ at snap position due to guide line overlay'
  ).not.toBe(0)
  canvas.assertNoErrors()
})

test('center snap guide: canvas differs at snap vs non-snap position', async () => {
  test.skip(process.platform === 'linux', 'Snap guide visual tests skipped on Linux CI')

  await createRects()

  const box = await page.getByTestId('canvas-element').boundingBox()
  if (!box) throw new Error('No canvas')

  // Move the selected center near the target center at x=140.
  await page.mouse.move(box.x + 340, box.y + 140)
  await page.mouse.down()
  await page.mouse.move(box.x + 150, box.y + 140, { steps: 15 })
  const nonSnapShot = await canvas.screenshotCanvas()

  await page.mouse.move(box.x + 142, box.y + 140, { steps: 15 })
  const snapShot = await canvas.screenshotCanvas()

  await page.mouse.up()

  expect(
    Buffer.compare(nonSnapShot, snapShot),
    'Canvas should differ at snap position due to center guide line overlay'
  ).not.toBe(0)
  canvas.assertNoErrors()
})

// The positions this drag lands on are checked in `tests/app/canvas/snapping.test.ts`; the
// picture of the rulers and the rounded rectangle is what needs a real canvas.
test('pixel rounding looks as it did', async () => {
  await canvas.clearCanvas()
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.state.snappingPreferences = { geometry: true, objects: false, pixelGrid: false }
    const id = store.createShape('RECTANGLE', 120.25, 100.25, 80, 80)
    store.select([id])
  })
  const box = await page.getByTestId('canvas-element').boundingBox()
  if (!box) throw new Error('No canvas')
  // The browser drops a pointer position's fraction, so the drags run between whole pixels; the
  // layer itself starts a quarter pixel off the grid.
  const at = (x: number, y: number) => ({ x: Math.round(box.x) + x, y: Math.round(box.y) + y })

  const start = at(160, 140)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  const first = at(166, 147)
  await page.mouse.move(first.x, first.y, { steps: 5 })
  await page.mouse.up()

  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.state.snappingPreferences.pixelGrid = true
  })
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  const second = at(173, 155)
  await page.mouse.move(second.x, second.y, { steps: 5 })
  if (process.platform === 'darwin') {
    // The rulers and the moved rectangle, apart from how wide the panels beside the canvas are.
    expect(await canvas.screenshotCanvasRegion(600, 500)).toMatchSnapshot(
      'pixel-rounding-without-guides.png'
    )
  }
  await page.mouse.up()
  canvas.assertNoErrors()
})
