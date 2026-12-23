import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { saveToOriginFile } from '#tests/helpers/libraries/files'

// What the manager and the instance update do, and what they select and undo, is covered by
// tests/app/libraries/manager-updates.test.ts; this test keeps the two dialogs' screenshots, which
// need a real webview.
test('library publish and update review dialogs render the changes', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()

  const source = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const pageNode = store.graph.getNode(store.state.currentPageId)
    if (!pageNode) throw new Error('Current page missing')
    const component = store.graph.createNode('COMPONENT', pageNode.id, {
      name: 'Button',
      componentKey: 'button',
      width: 80,
      height: 32,
      cornerRadius: 4,
      fills: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0.8, b: 0.1, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL'
        }
      ]
    })
    store.graph.createNode('TEXT', component.id, {
      name: 'Label',
      text: 'Old',
      x: 16,
      y: 6,
      width: 48,
      height: 20
    })
    const card = store.graph.createNode('COMPONENT', pageNode.id, {
      name: 'Card',
      componentKey: 'card',
      x: 180,
      width: 160,
      height: 100
    })
    store.requestRender()
    return { buttonId: component.id, cardId: card.id }
  })
  // The library lives in its file, which other tabs find it by.
  await saveToOriginFile(page, 'manager-e2e.fig')

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await page.getByRole('button', { name: 'Publish library' }).click()
  const publish = page.getByRole('dialog').filter({ hasText: 'Publish library' })
  await publish.getByLabel('Library ID').fill('manager-e2e')
  await publish.getByLabel('Library name').fill('Manager E2E')
  await publish.getByRole('button', { name: 'Publish library' }).click()
  await expect(publish.getByLabel('Library ID')).toBeHidden()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+KeyN')
  await expect.poll(() => page.evaluate(() => !!window.openPencil?.getStore?.())).toBe(true)

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const manager = page.getByTestId('asset-libraries-dialog')
  const libraryRow = manager.getByText('Manager E2E').locator('..').locator('..')
  await libraryRow.getByRole('button', { name: 'Enable library' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'List view' }).click()
  await page
    .getByTestId('asset-item')
    .filter({ hasText: 'Button' })
    .getByTestId('asset-insert')
    .click()
  await page
    .getByTestId('asset-item')
    .filter({ hasText: 'Card' })
    .getByTestId('asset-insert')
    .click()

  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const instances = [...store.graph.getAllNodes()].filter((node) => node.type === 'INSTANCE')
    if (instances.some((instance) => !instance.componentId))
      throw new Error('Inserted instance missing')
    const second = store.graph.addPage('Second')
    for (const instance of instances) {
      if (instance.componentId)
        store.graph.createNode('INSTANCE', second.id, { componentId: instance.componentId })
    }
  })

  await page.getByTestId('tabbar-tab').nth(0).click()
  await page.evaluate(({ buttonId, cardId }) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.graph.updateNode(buttonId, {
      width: 144,
      height: 48,
      name: 'Button updated',
      cornerRadius: 14,
      fills: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0.25, b: 0.1, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL'
        }
      ]
    })
    const label = store.graph.getChildren(buttonId).find((node) => node.type === 'TEXT')
    if (label) store.graph.updateNode(label.id, { text: 'New', x: 48, y: 14 })
    store.graph.updateNode(cardId, { name: 'Card updated', width: 240, height: 140 })
    store.requestRender()
  }, source)
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await page.getByRole('button', { name: 'Publish library' }).click()
  await publish.getByLabel('Revision description').fill('Wider button')
  await expect(publish).toHaveScreenshot('library-publish-changes.png', {
    animations: 'disabled'
  })
  const searchChanges = publish.getByPlaceholder('Search changes')
  await searchChanges.fill('Button')
  await publish.getByLabel('Changes').click()
  await searchChanges.fill('')
  await publish.getByLabel('Card updated').click()
  await publish.getByLabel('Button updated').click()
  await publish.getByRole('button', { name: 'Publish library' }).click()
  await expect(publish.getByLabel('Revision description')).toBeHidden()
  await page.getByTestId('tabbar-tab').nth(1).click()

  await page.getByTestId('left-panel-assets-tab').click()
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const ids = [...store.graph.getAllNodes()]
      .filter((node) => {
        if (node.type !== 'INSTANCE' || !node.componentId) return false
        return store.graph.getNode(node.componentId)?.name.includes('Button')
      })
      .map((node) => node.id)
    store.select([ids[0]])
  })
  const instanceUpdate = page.getByRole('button', { name: 'Update selected instance' })
  await instanceUpdate.click()
  await page.getByTestId('instance-review-update').click()
  const reviewDialog = page.getByTestId('library-update-review')
  await expect(reviewDialog.getByRole('img', { name: 'Updated' })).toBeVisible()
  await expect(reviewDialog).toHaveScreenshot('library-update-side-by-side.png', {
    animations: 'disabled'
  })
})
