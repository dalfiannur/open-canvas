import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { openTour } from '#tests/helpers/demo'

// Layers panel behaviour on the tour is in tests/app/layers/panel.test.ts. This stays here
// because it needs a click outside the input, which a unit test's page does not report.

const editor = useEditorSetup('/demo?test')

test.beforeAll(async ({ tour }) => {
  await openTour(editor.page, tour)
})

function layerRows() {
  return editor.page.locator('[data-node-id]')
}

async function getLayerNames(): Promise<string[]> {
  const rows = layerRows()
  const count = await rows.count()
  const names: string[] = []
  for (let i = 0; i < count; i++) {
    const text = await rows.nth(i).innerText()
    names.push(text.trim())
  }
  return names
}

test('clicking outside rename input commits', async () => {
  const row = layerRows().first()
  await row.dblclick()

  const input = editor.page.getByTestId('layers-item-input')
  await expect(input).toBeVisible()
  await input.fill('After Outside Click')

  await editor.page.mouse.click(500, 400)
  await editor.canvas.waitForRender()

  await expect(input).not.toBeVisible()
  const names = await getLayerNames()
  expect(names).toContain('After Outside Click')

  editor.canvas.assertNoErrors()
})
