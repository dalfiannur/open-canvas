import type { Vector } from '@open-pencil/scene-graph/primitives'

import type * as ThemeModule from '@/app/shell/theme'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { effectDriver } from '#tests/helpers/properties/effect-driver'
import { pageModule } from '#tests/helpers/runner/browser/handle'

test('inline effect settings in light', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const themeModule = await pageModule<typeof ThemeModule>(page, '/src/app/shell/theme.ts')
  await themeModule.evaluate(async (module) => {
    module.useAppTheme().setTheme('light')
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
    editor.updateNode(id, {
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.25 },
          offset: { x: 0, y: 4 },
          radius: 12,
          spread: 0,
          visible: true
        }
      ]
    })
    editor.select([id])
  })
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  await expect(section).toHaveScreenshot('inline-shadow-light.png')
})

test('switch an effect to Glass and lay out its settings', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const themeModule = await pageModule<typeof ThemeModule>(page, '/src/app/shell/theme.ts')
  await themeModule.evaluate(async (module) => {
    module.useAppTheme().setTheme('light')
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
    editor.updateNode(id, {
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.25 },
          offset: { x: 0, y: 4 },
          radius: 12,
          spread: 0,
          visible: true
        }
      ]
    })
    editor.select([id])
  })
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  await section.getByRole('combobox', { name: 'Effects', exact: true }).click()
  await page.getByRole('option', { name: 'Glass', exact: true }).click()
  await expect(section.getByText('Frost', { exact: true })).toBeVisible()
  await expect(section).toHaveScreenshot('inline-glass-light.png')
})

test('switch an effect to Noise and Texture and lay out their settings as Figma does', async ({
  page
}) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const scene = effectDriver(() => page)
  await scene.build()
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  await section.getByRole('combobox', { name: 'Effects', exact: true }).click()
  await page.getByRole('option', { name: 'Noise', exact: true }).click()
  await section.getByRole('button', { name: 'Duo', exact: true }).click()
  await expect(section).toHaveScreenshot('inline-noise-light.png')

  await section.getByRole('combobox', { name: 'Effects', exact: true }).click()
  await page.getByRole('option', { name: 'Texture', exact: true }).click()
  await expect(section).toHaveScreenshot('inline-texture-light.png')
})

test('turn a layer blur progressive and drag where it ends', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const id = await page.evaluate(() => {
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    editor.state.zoom = 1
    editor.state.panX = 0
    editor.state.panY = 0
    const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
    editor.updateNode(id, {
      effects: [
        {
          type: 'LAYER_BLUR',
          color: { r: 0, g: 0, b: 0, a: 0 },
          offset: { x: 0, y: 0 },
          radius: 12,
          spread: 0,
          visible: true
        }
      ]
    })
    editor.select([id])
    return id
  })
  const blur = () =>
    page.evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.effects[0], id)
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  await expect(section.getByText('Blur', { exact: true })).toBeVisible()
  await section.getByRole('button', { name: 'Progressive', exact: true }).click()
  // As in Figma, a blur turned progressive runs from none at the top to its radius at the bottom.
  await expect
    .poll(async () => (await blur())?.progressive)
    .toEqual({ startRadius: 0, startOffset: { x: 0.5, y: 0 }, endOffset: { x: 0.5, y: 1 } })
  await expect(section.getByText('Start', { exact: true })).toBeVisible()
  await expect(section.getByText('End', { exact: true })).toBeVisible()

  const start = section.getByRole('spinbutton', { name: 'Start', exact: true })
  await start.focus()
  await start.fill('4')
  await start.press('Enter')
  await expect.poll(async () => (await blur())?.progressive?.startRadius).toBe(4)
  // While its settings are open, the canvas shows the blur's start and end in place of the selection.
  await canvas.waitForRender()
  expect(await canvas.screenshotCanvasRegion(380, 320)).toMatchSnapshot(
    'progressive-blur-handles.png'
  )

  // The end's handle sits at the bottom centre; a drag moves it to whole pixels of the layer.
  await canvas.drag(190, 220, 140.4, 190.4)
  await expect
    .poll(async () => (await blur())?.progressive?.endOffset)
    .toEqual({ x: 40 / 180, y: 0.75 })
  await canvas.undo()
  await expect.poll(async () => (await blur())?.progressive?.endOffset).toEqual({ x: 0.5, y: 1 })
})

// Figma desktop 126: each drag in a colour picker is one undo step, and Escape closes the picker
// keeping them.
test('each drag in a shadow’s colour picker is one undo step that Escape keeps', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const shadow = effectDriver(() => page)
  await shadow.build()
  await canvas.clearHistory()
  const color = async () => {
    const effect = await shadow.effect()
    if (!effect) throw new Error('The shadow is gone')
    return effect.color
  }
  const before = await color()

  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  await section
    .locator('[data-property="effect-color"]')
    .getByRole('button', { name: 'Edit color' })
    .click()
  const area = page.locator('[data-picker-content] .cursor-crosshair').first()
  const box = await area.boundingBox()
  if (!box) throw new Error('Missing colour area')
  const at = (x: number, y: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y })
  async function drag(from: Vector, to: Vector) {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
  }
  await drag(at(0.9, 0.1), at(0.5, 0.4))
  const first = await color()
  await drag(at(0.5, 0.4), at(0.2, 0.3))
  const second = await color()
  expect(first).not.toEqual(before)
  expect(second).not.toEqual(first)

  await page.keyboard.press('Escape')
  await expect(page.locator('[data-picker-content]')).toBeHidden()
  expect(await color()).toEqual(second)
  await canvas.undo()
  await expect.poll(color).toEqual(first)
  await canvas.undo()
  await expect.poll(color).toEqual(before)
  canvas.assertNoErrors()
})
