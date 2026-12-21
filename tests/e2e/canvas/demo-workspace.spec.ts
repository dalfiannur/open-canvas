import type { Page } from '@playwright/test'

import type * as ThemeModule from '@/app/shell/theme'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { openTour } from '#tests/helpers/demo'
import { pageModule } from '#tests/helpers/runner/browser/handle'

async function openDemo(page: Page, tour: readonly number[]) {
  const canvas = new CanvasHelper(page)
  await page.goto('/demo?test&no-chrome&no-rulers')
  await canvas.waitForInit()
  await openTour(page, tour)
  return canvas
}

async function setAppTheme(page: Page, theme: 'dark' | 'light') {
  const themeModule = await pageModule<typeof ThemeModule>(page, '/src/app/shell/theme.ts')
  await themeModule.evaluate(async (themeModule, value) => {
    themeModule.useAppTheme().setTheme(value)
  }, theme)
  await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme)
}

test.use({ viewport: { width: 1200, height: 900 } })

// The tour screenshot includes an off-screen issue pin, which follows the canvas marker preference.
test.use({
  storageState: async ({ baseURL }, use) => {
    if (!baseURL) throw new Error('Browser test baseURL is required')
    await use({
      cookies: [],
      origins: [
        {
          origin: new URL(baseURL).origin,
          localStorage: [
            {
              name: 'open-pencil:preferences:v1',
              value: JSON.stringify({
                version: 1,
                onboarding: { aiSetup: 'done' },
                designCheck: { showOnCanvas: true }
              })
            }
          ]
        }
      ]
    })
  }
})

test('the tour opens on its first chapter, the rest below it', async ({ page, tour }) => {
  const canvas = await openDemo(page, tour)
  const opened = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor unavailable')
    const pageId = store.state.currentPageId
    const sections = store.graph
      .getChildren(pageId)
      .filter((node) => node.type === 'SECTION')
      .sort((a, b) => a.y - b.y)
    const [first] = sections
    return {
      name: store.state.documentName,
      pages: store.graph.getPages().map((item) => item.name),
      chapters: sections.map((section) => section.name),
      unsaved: store.hasUnsavedChanges(),
      first: {
        x: first.x * store.state.zoom + store.state.panX,
        y: first.y * store.state.zoom + store.state.panY,
        width: first.width * store.state.zoom,
        height: first.height * store.state.zoom
      }
    }
  })
  expect(opened).toMatchObject({
    name: 'Demo',
    pages: ['Tour'],
    chapters: [
      '1 · Hello',
      '2 · Slots',
      '3 · Controls',
      '4 · Modes',
      '5 · Shaders',
      '6 · Code',
      '7 · Lint',
      '8 · Yours'
    ],
    unsaved: false
  })
  const box = await canvas.canvas.boundingBox()
  if (!box) throw new Error('Canvas unavailable')
  expect(opened.first.x).toBeGreaterThanOrEqual(0)
  expect(opened.first.y).toBeGreaterThanOrEqual(0)
  expect(opened.first.x + opened.first.width).toBeLessThanOrEqual(box.width)
  expect(opened.first.y + opened.first.height).toBeLessThanOrEqual(box.height)
  await waitForSettledScene(page)
  canvas.assertNoErrors()
  expect(await canvas.screenshotCanvasRegion(1200, 900)).toMatchSnapshot('demo-tour-dark.png', {
    maxDiffPixels: 100
  })
})

// The modes the theme picks, the page colour and that the theme is no edit are checked in
// tests/app/demo/theme.test.ts, and that tokens and main-component edits undo in
// packages/core/tests/editor/components/main-edits-undo.test.ts.
test('the tour draws in the light and in the dark app theme', async ({ page, tour }) => {
  const canvas = await openDemo(page, tour)
  const themeMode = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Editor unavailable')
      const pageId = store.state.currentPageId
      const collection = [...store.graph.variableCollections.values()].find(
        (item) => item.name === 'Theme'
      )
      const modeId = collection && store.graph.getNodeVariableModeId(pageId, collection.id)
      return collection?.modes.find((mode) => mode.modeId === modeId)?.name
    })
  await setAppTheme(page, 'light')
  await expect.poll(themeMode).toBe('Light')
  await waitForSettledScene(page)
  expect(await canvas.screenshotCanvasRegion(1200, 900)).toMatchSnapshot('demo-tour-light.png', {
    maxDiffPixels: 100
  })

  await setAppTheme(page, 'dark')
  await expect.poll(themeMode).toBe('Dark')
})
