import type { Page } from '@playwright/test'

import { expect, test, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { propertySection } from '#tests/helpers/properties'

let page: Page
let canvas: CanvasHelper

async function chooseBlend(sectionName: string, option: string) {
  const section = propertySection(page, sectionName)
  await section.getByRole('combobox', { name: 'Blend mode' }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
  await canvas.waitForRender()
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async ({ browser }) => {
  page = await openPage(browser)
  await page.goto('/?test')
  canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const props = {
      fills: [
        {
          type: 'SOLID' as const,
          color: { r: 0.85, g: 0.2, b: 0.15, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL' as const
        }
      ],
      effects: [
        {
          type: 'DROP_SHADOW' as const,
          color: { r: 0, g: 0, b: 0, a: 0.25 },
          offset: { x: 0, y: 4 },
          radius: 8,
          spread: 0,
          visible: true,
          blendMode: 'NORMAL' as const
        }
      ],
      fillStyleId: '1:10',
      effectStyleId: '1:11',
      width: 160,
      height: 100
    }
    const first = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
      ...structuredClone(props),
      name: 'Blend first',
      x: 160,
      y: 160
    })
    store.select([first.id])
  })
  await canvas.waitForRender()
})

test.afterAll(async () => {
  await page.close()
})

// The blend mode edits are covered by tests/app/properties/blend-modes.test.ts; only how the
// expanded effect settings paint needs a real browser.
test('effect blend mode settings render', async () => {
  const effects = propertySection(page, 'Effects')
  await effects.getByRole('button', { name: 'Expand effect settings' }).click()
  await chooseBlend('Effects', 'Screen')
  await expect(effects).toHaveScreenshot('effect-blend-mode.png')
})
