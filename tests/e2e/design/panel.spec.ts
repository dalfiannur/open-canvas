import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, expectInViewport, test, useEditorSetup } from '#tests/e2e/fixtures'
import { propertyItems, propertySection } from '#tests/helpers/properties'

// What the panel's sections and controls do lives in tests/app/design/panel.test.ts; what stays
// here needs a real layout (text fitting, computed opacity, viewport) or a real screenshot. The
// tests share one page, each building on the layer the one before left.
const editor = useEditorSetup()

function designPanel() {
  return editor.page.getByTestId('design-panel-single')
}

function fillSection() {
  return propertySection(editor.page, 'Fill')
}

function strokeSection() {
  return propertySection(editor.page, 'Stroke')
}

function effectsSection() {
  return propertySection(editor.page, 'Effects')
}

test('selecting a rectangle shows design panel with type and name', async () => {
  await editor.canvas.drawRect(100, 100, 120, 80)
  await editor.canvas.waitForRender()

  await expect(designPanel()).toBeVisible()
  await expect(designPanel()).toHaveScreenshot('design-panel-position-appearance.png')
})

test('fill and stroke hex values fit their fields', async () => {
  const fillItem = propertyItems(editor.page, 'fills').first()
  const metrics = await fillItem.locator('[data-property="color-hex"]').evaluate((element) => ({
    fits: element.scrollWidth <= element.clientWidth,
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth
  }))
  expect(metrics.fits, JSON.stringify(metrics)).toBe(true)

  // The screenshot of the rows below shows the colour picked here, from the colour area's corner.
  const swatch = fillSection().getByTestId('fill-picker-swatch').first()
  await swatch.click()
  const colorArea = editor.page.locator('.cursor-crosshair').first()
  await expect(colorArea).toBeVisible()
  const box = expectDefined(await colorArea.boundingBox(), 'color area bounds')
  await editor.page.mouse.click(box.x + box.width - 10, box.y + 10)
  await swatch.click()
  await editor.canvas.waitForRender()

  await strokeSection().getByRole('button', { name: 'Add stroke' }).click()
  await editor.canvas.waitForRender()
  const strokeHex = propertyItems(editor.page, 'strokes')
    .first()
    .locator('[data-property="color-hex"]')
  expect(await strokeHex.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true
  )
})

test('effect row remove stays visible', async () => {
  await effectsSection().getByRole('button', { name: 'Add effect' }).click()
  await editor.canvas.waitForRender()

  const effectItem = propertyItems(editor.page, 'effects').first()
  await effectItem.locator('[data-property="effect-expand"]').click()

  const remove = effectItem.getByRole('button', { name: 'Remove effect' })
  await expect(remove).toHaveCSS('opacity', '1')
  await editor.page.getByRole('tab', { name: 'Design' }).focus()
  await editor.page.mouse.move(0, 0)
  await expect(remove).toHaveCSS('opacity', '1')
})

test('paint effect and export rows share compact visual anatomy', async () => {
  const exportSection = propertySection(editor.page, 'Export')
  await exportSection.getByRole('button', { name: 'Add export' }).click()
  await editor.canvas.waitForRender()
  await editor.page.mouse.move(0, 0)

  await expect(designPanel()).toHaveScreenshot('design-panel-paint-effects-export.png')
})

test('boolean operations menu opens inside the viewport', async () => {
  await editor.canvas.drawRect(300, 100, 60, 60)
  await editor.canvas.drawRect(400, 100, 60, 60)
  await editor.canvas.selectAll()
  await editor.canvas.waitForRender()

  await editor.page.getByTestId('boolean-operations-trigger').click()
  await expectInViewport(editor.page, editor.page.getByTestId('boolean-operation-booleanUnion'))
})
