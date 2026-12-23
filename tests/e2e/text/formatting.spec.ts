import type { Page } from '@playwright/test'

import { test, expect, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { getEditingTextId } from '#tests/helpers/store'

let page: Page
let canvas: CanvasHelper

test.describe.configure({ mode: 'serial' })

test.beforeAll(async ({ browser }) => {
  // Tall enough for the whole Typography section, which its screenshot shows.
  page = await openPage(browser, { viewport: { width: 1280, height: 1100 } })
  await page.goto('/?test')
  canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await canvas.clearCanvas()

  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.state.zoom = 1
    store.state.panX = 0
    store.state.panY = 0
    const id = store.createShape('TEXT', 200, 200, 150, 30)
    store.graph.updateNode(id, { text: 'Hello World', fontSize: 18 })
    store.select([id])
  })
  await canvas.waitForRender()
  await canvas.pressKey('Escape')
  await canvas.waitForRender()
})

test.afterAll(async () => {
  await page.close()
})

test('typography controls use compact labeled anatomy', async () => {
  await canvas.pressKey('Escape')
  await canvas.waitForRender()
  await canvas.click(275, 215)
  await canvas.waitForRender()

  const typography = page.getByRole('region', { name: 'Typography' })
  await expect(typography.getByRole('button', { name: 'Font family' })).toBeVisible()
  await expect(typography.getByRole('combobox', { name: 'Font weight' })).toBeVisible()
  await expect(typography.getByRole('spinbutton', { name: 'Font size' })).toBeVisible()
  await expect(typography.getByRole('spinbutton', { name: 'Line height' })).toBeVisible()
  await expect(typography.getByRole('spinbutton', { name: 'Letter spacing' })).toBeVisible()
  await expect(typography.getByRole('combobox', { name: 'Direction' })).toBeVisible()
  await expect(typography.getByRole('combobox', { name: 'Text case' })).toBeVisible()
  await expect(typography.getByRole('combobox', { name: 'Truncation' })).toBeVisible()
  await expect(typography.getByRole('switch', { name: 'Standard ligatures' })).toBeVisible()

  const alignment = typography.getByRole('group', { name: 'Text alignment' })
  await expect(alignment.getByRole('button', { name: 'Align left' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await alignment.getByRole('button', { name: 'Align center horizontally' }).click()
  await canvas.waitForRender()
  await expect(
    alignment.getByRole('button', { name: 'Align center horizontally' })
  ).toHaveAttribute('aria-pressed', 'true')

  await expect(typography).toHaveScreenshot('typography-panel.png')
})

test('double-click word select changes canvas screenshot', async () => {
  await canvas.pressKey('Escape')
  await canvas.waitForRender()

  const baseline = await canvas.screenshotCanvas()

  await canvas.dblclick(275, 215)
  await expect.poll(() => getEditingTextId(page)).not.toBeNull()
  await canvas.waitForRender()

  const selected = await canvas.screenshotCanvas()

  expect(Buffer.compare(baseline, selected)).not.toBe(0)
  await canvas.pressKey('Escape')
  await canvas.waitForRender()
  canvas.assertNoErrors()
})
