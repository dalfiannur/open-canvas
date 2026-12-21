import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetup, withHeldClock } from '#tests/e2e/fixtures'
import { propertyField, propertyItems, propertySection } from '#tests/helpers/properties'

const editor = useEditorSetup('/?test', { clock: true })

test('appearance fields share control height and show variable actions', async () => {
  await editor.canvas.clearCanvas()
  await editor.canvas.drawRect(200, 200, 80, 80)

  const section = propertySection(editor.page, 'Appearance')
  const controls = [
    section.getByRole('combobox', { name: 'Blend mode' }),
    section.getByRole('spinbutton', { name: 'Opacity' }),
    section.getByRole('spinbutton', { name: 'Radius' }),
    section.getByRole('spinbutton', { name: 'Corner smoothing' })
  ]
  for (const control of controls) {
    await expect(control).toHaveCSS('height', '24px')
  }

  const applyVariable = section.getByRole('button', { name: 'Apply variable' }).first()
  await expect(applyVariable).toBeVisible()
  await expect(applyVariable).toHaveCSS('opacity', '1')
  await expect(applyVariable).toHaveCSS('width', '20px')
  await expect(applyVariable).toHaveCSS('height', '20px')

  // Hover tints the button like the field's menu button beside it, with no fade.
  await expect(applyVariable).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await applyVariable.hover()
  await expect(applyVariable).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')

  // The shared picker opens beside the panel, to the left of its trigger, like Figma's.
  await applyVariable.click()
  const picker = editor.page.getByRole('dialog', { name: 'Apply variable' })
  await expect(picker).toBeVisible()
  await expect(picker).toHaveAttribute('data-side', 'left')
  const triggerBox = expectDefined(await applyVariable.boundingBox(), 'variable trigger bounds')
  const pickerBox = expectDefined(await picker.boundingBox(), 'variable picker bounds')
  expect(pickerBox.x + pickerBox.width).toBeLessThanOrEqual(triggerBox.x)
  // Escape closes the picker once it holds focus, as it does for a person.
  await expect(picker.getByRole('textbox', { name: 'Search…' })).toBeFocused()
  await editor.page.keyboard.press('Escape')
  await expect(picker).toBeHidden()

  // Near the bottom of the window it shifts up to stay fully visible.
  const viewport = editor.page.viewportSize()
  if (!viewport) throw new Error('Viewport unavailable')
  const height = Math.ceil(triggerBox.y + triggerBox.height + 24)
  await editor.page.setViewportSize({ width: viewport.width, height })
  try {
    await applyVariable.click()
    await expect(picker).toBeVisible()
    await expect(picker.getByRole('textbox', { name: 'Search…' })).toBeFocused()
    const shifted = expectDefined(await picker.boundingBox(), 'shifted picker bounds')
    expect(shifted.y).toBeGreaterThanOrEqual(0)
    expect(shifted.y + shifted.height).toBeLessThanOrEqual(height)
    await editor.page.keyboard.press('Escape')
  } finally {
    await editor.page.setViewportSize(viewport)
  }
})

test('paint fields retain editable color and opacity widths', async () => {
  await editor.canvas.clearCanvas()
  await editor.canvas.drawRect(200, 200, 80, 80)
  const fillItem = propertyItems(editor.page, 'fills').first()
  const paintField = fillItem.locator('[data-slot="paint-field"]')
  await expect(paintField).toHaveCSS('height', '24px')
  const colorBox = expectDefined(
    await fillItem.getByRole('textbox', { name: 'Fill' }).boundingBox(),
    'fill color bounds'
  )
  const opacityBox = expectDefined(
    await fillItem.getByRole('spinbutton', { name: 'Opacity' }).boundingBox(),
    'fill opacity bounds'
  )
  expect(colorBox.width).toBeGreaterThanOrEqual(42)
  expect(opacityBox.width).toBeGreaterThanOrEqual(40)
})

test('property fields show only the most specific tooltip', async () => {
  await editor.canvas.clearCanvas()
  await editor.canvas.drawRect(200, 200, 80, 80)

  const widthField = propertyField(editor.page, 'width')
  const variableTrigger = widthField.getByRole('button', { name: 'Apply variable' })
  const tooltips = editor.page.getByRole('tooltip')

  await widthField.hover({ position: { x: 40, y: 12 } })
  await expect(tooltips).toHaveText('Width')
  await expect(tooltips).toHaveCount(1)

  await variableTrigger.hover()
  await expect(tooltips).toHaveText('Apply variable')
  await expect(tooltips).toHaveCount(1)

  await editor.page.mouse.move(500, 400)
  await variableTrigger.focus()
  await expect(tooltips).toHaveText('Apply variable')
  await expect(tooltips).toHaveCount(1)

  await propertyField(editor.page, 'height').hover({ position: { x: 40, y: 12 } })
  await expect(tooltips).toHaveText('Height')
  await expect(tooltips).toHaveCount(1)
})

test('moving to a neighbouring control shows its tooltip without the delay', async () => {
  await editor.canvas.clearCanvas()
  await editor.canvas.drawRect(200, 200, 80, 80)

  const fillItem = propertyItems(editor.page, 'fills').first()
  const tooltips = editor.page.getByRole('tooltip')
  await expect(fillItem).toBeVisible()
  await withHeldClock(editor.page, async () => {
    await fillItem.getByRole('button', { name: 'Toggle visibility' }).hover()
    await editor.page.clock.runFor(500)
    await expect(tooltips).toHaveText('Toggle visibility')

    await fillItem.getByRole('button', { name: 'Remove fill' }).hover()
    await editor.page.clock.runFor(50)
    await expect(tooltips).toHaveText('Remove fill')

    await editor.page.mouse.move(500, 400)
    await editor.page.clock.runFor(1_000)
    await fillItem.getByRole('button', { name: 'Toggle visibility' }).hover()
    await editor.page.clock.runFor(50)
    await expect(tooltips).toHaveCount(0)
  })
})

test('a picker focusing its first control on open shows no tooltip until keyboard focus', async () => {
  await editor.canvas.clearCanvas()
  await editor.canvas.drawRect(200, 200, 80, 80)

  const fillSwatch = propertyItems(editor.page, 'fills').first().getByTestId('fill-picker-swatch')
  await expect(fillSwatch).toBeVisible()
  await withHeldClock(editor.page, async () => {
    await fillSwatch.click()
    await expect(editor.page.getByTestId('fill-picker-tab-solid')).toBeFocused()
    await editor.page.clock.runFor(1_000)
    await expect(editor.page.getByRole('tooltip')).toHaveCount(0)

    await editor.page.keyboard.press('Tab')
    await expect(editor.page.getByTestId('fill-picker-tab-gradient')).toBeFocused()
    await editor.page.clock.runFor(1_000)
    await expect(editor.page.getByRole('tooltip')).toHaveText('Gradient')
    await editor.page.keyboard.press('Escape')
  })
})
