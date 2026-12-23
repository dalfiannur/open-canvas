import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

// The panel's lists, search, inserts and browser controls run in
// `tests/app/assets-panel/assets-panel.test.ts`; what stays here needs the page's pixels, its
// drag and drop, or the tour the Cloud gallery serves.

test('the library browser draws a component live, and every variant on one canvas', async ({
  page
}) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()

  const setId = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const set = store.graph.createNode('COMPONENT_SET', store.state.currentPageId, {
      name: 'Button',
      x: 80,
      y: 80,
      width: 260,
      height: 100,
      componentPropertyDefinitions: [
        {
          id: 'prop:type',
          name: 'Type',
          type: 'VARIANT',
          defaultValue: 'Secondary',
          variantOptions: ['Primary', 'Secondary']
        }
      ]
    })
    for (const [index, [name, value]] of [
      ['Primary', 'Primary'],
      ['Secondary', 'Secondary'],
      ['Secondary duplicate', 'Secondary']
    ].entries()) {
      const variant = store.graph.createNode('COMPONENT', set.id, {
        name: `Type=${name}`,
        x: index * 140,
        width: 96 + index * 18,
        height: 40,
        componentPropertyValues: { Type: value }
      })
      store.graph.createNode('TEXT', variant.id, {
        name: 'Label',
        text: name,
        width: 72,
        height: 20
      })
    }
    store.requestRender()
    return set.id
  })
  await canvas.waitForRender()

  await page.getByTestId('left-panel-assets-tab').click()
  await page.locator(`[data-asset-id="${setId}"]`).click()
  const browser = page.getByTestId('library-browser')
  await expect(browser).toBeVisible()
  // The playground draws the component live, on its page's color.
  await expect(browser.getByTestId('library-browser-playground')).toHaveScreenshot(
    'library-browser-playground.png',
    { animations: 'disabled' }
  )

  // Two variants share Type=Secondary, so the variants stage lists every variant.
  await browser.getByTestId('library-browser-stage').getByText('Variants').click()
  await expect(browser.getByTestId('library-browser-variant')).toHaveCount(3)
  // Every variant is drawn under its cell on one canvas.
  await expect(browser.getByTestId('library-browser-variants')).toHaveScreenshot(
    'library-browser-variants.png',
    { animations: 'disabled' }
  )
  canvas.assertNoErrors()
})

test('an asset dragged onto the canvas inserts an instance of its component', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()

  const componentId = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.state.panX = 0
    store.state.panY = 0
    store.state.zoom = 1
    const component = store.graph.createNode('COMPONENT', store.state.currentPageId, {
      name: 'Toolbar button',
      x: 100,
      y: 120,
      width: 96,
      height: 40
    })
    store.requestRender()
    return component.id
  })
  await canvas.waitForRender()

  await page.getByTestId('left-panel-assets-tab').click()
  const canvasBox = expectDefined(await canvas.canvas.boundingBox(), 'canvas bounds')
  await page
    .locator(`[data-asset-id="${componentId}"]`)
    .dragTo(canvas.canvas, { targetPosition: { x: canvasBox.width / 2, y: canvasBox.height / 2 } })
  await canvas.waitForRender()

  const inserted = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const selected = store.graph.getNode([...store.state.selectedIds][0] ?? '')
    return { type: selected?.type, componentId: selected?.componentId }
  })
  expect(inserted).toEqual({ type: 'INSTANCE', componentId })
  canvas.assertNoErrors()
})

test('demo exposes component set assets', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/demo')
  await canvas.waitForInit()

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'List view' }).click()
  const assetsPanel = page.getByTestId('assets-panel')

  // Each component set lists once, with its variant count, and its variants have no rows of
  // their own.
  const rows = assetsPanel.getByTestId('asset-item')
  await expect(rows.first()).toBeVisible()
  const ids = await rows.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-asset-id') ?? '')
  )
  const listed = await page.evaluate((ids) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    return ids.map((id) => {
      const node = store.graph.getNode(id)
      const parent = node?.parentId ? store.graph.getNode(node.parentId) : undefined
      return {
        id,
        type: node?.type,
        inSet: parent?.type === 'COMPONENT_SET',
        variants: node?.type === 'COMPONENT_SET' ? node.childIds.length : 0,
        // The summary names the set's variant properties, so a set without any has none.
        summarized:
          node?.type === 'COMPONENT_SET' &&
          node.componentPropertyDefinitions.some((definition) => definition.type === 'VARIANT')
      }
    })
  }, ids)
  const sets = listed.filter((asset) => asset.type === 'COMPONENT_SET')
  expect(sets.length).toBeGreaterThan(0)
  expect(listed.filter((asset) => asset.inSet)).toEqual([])
  for (const set of sets) {
    const summary = rows
      .and(page.locator(`[data-asset-id="${set.id}"]`))
      .getByTestId('asset-variant-summary')
    if (set.summarized) await expect(summary).toContainText(`${set.variants} variants`)
    else await expect(summary).toHaveCount(0)
  }
  expect(sets.some((set) => set.summarized)).toBe(true)

  canvas.assertNoErrors()
})
