import type { Page } from '@playwright/test'

import { expect, test, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { propertySection } from '#tests/helpers/properties'

let page: Page
let canvas: CanvasHelper

async function selectOption(label: string, option: string) {
  const section = propertySection(page, 'Component properties')
  await section.getByRole('combobox', { name: label }).click()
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
    const pageId = store.state.currentPageId
    const iconA = store.graph.createNode('COMPONENT', pageId, { name: 'Icon A' })
    store.graph.createNode('RECTANGLE', iconA.id, { name: 'A shape' })
    const iconB = store.graph.createNode('COMPONENT', pageId, { name: 'Icon B' })
    store.graph.createNode('ELLIPSE', iconB.id, { name: 'B shape' })
    const componentSet = store.graph.createNode('COMPONENT_SET', pageId, {
      name: 'Card',
      componentPropertyDefinitions: [
        { id: '30:1', name: 'State', type: 'VARIANT', defaultValue: 'Default' },
        { id: '30:2', name: 'Label', type: 'TEXT', defaultValue: 'Default label' },
        { id: '30:3', name: 'Show badge', type: 'BOOLEAN', defaultValue: 'true' },
        { id: '30:4', name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: iconA.id }
      ]
    })
    const createVariant = (name: string, state: string, x: number) => {
      const component = store.graph.createNode('COMPONENT', componentSet.id, {
        name,
        x,
        width: 220,
        height: 100,
        componentPropertyValues: { State: state }
      })
      store.graph.createNode('TEXT', component.id, {
        name: 'Label',
        text: `${state} label`,
        componentPropertyReferences: [{ propertyId: '30:2', field: 'TEXT' }]
      })
      store.graph.createNode('FRAME', component.id, {
        name: 'Badge',
        componentPropertyReferences: [{ propertyId: '30:3', field: 'VISIBLE' }]
      })
      const icon = store.graph.createInstance(iconA.id, component.id, { name: 'Icon' })
      if (!icon) throw new Error('Expected nested icon')
      store.graph.updateNode(icon.id, {
        componentPropertyReferences: [{ propertyId: '30:4', field: 'INSTANCE_SWAP' }]
      })
      return component
    }
    const primary = createVariant('Default card', 'Default', 0)
    createVariant('Hover card', 'Hover', 260)
    const instance = store.graph.createInstance(primary.id, pageId, { x: 200, y: 300 })
    if (!instance) throw new Error('Expected instance')
    store.select([instance.id])
  })
  await canvas.waitForRender()
})

test.afterAll(async () => {
  await page.close()
})

// The property controls and their edits are covered by tests/app/properties/component-properties.test.ts;
// the canvas redrawing as text is typed, and how the controls paint, need a real browser.
test('typing a text property redraws the canvas', async () => {
  const text = propertySection(page, 'Component properties').getByRole('textbox', { name: 'Label' })
  const before = await canvas.screenshotCanvas()
  await text.fill('Live')
  await expect(text).toBeFocused()
  await expect.poll(async () => (await canvas.screenshotCanvas()).equals(before)).toBe(false)
  await text.blur()
})

test('renders all component property control types', async () => {
  const section = propertySection(page, 'Component properties')
  const text = section.getByRole('textbox', { name: 'Label' })
  await text.fill('Custom label')
  await text.blur()
  await section.getByRole('switch', { name: 'Show badge' }).click()
  await selectOption('Icon', 'Icon B')
  await selectOption('State', 'Hover')
  await canvas.waitForRender()
  await expect(section).toHaveScreenshot('component-properties-controls.png')
})
