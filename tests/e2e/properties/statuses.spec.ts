import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { statusLabelCenter } from '#tests/helpers/canvas/status-labels'

const editor = useEditorSetupWithClear('/?test')

/** Builds a section and selects it, returning its id. */
async function createSection() {
  return editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const section = store.graph.createNode('SECTION', store.state.currentPageId, {
      name: 'Checkout',
      x: 120,
      y: 160,
      width: 400,
      height: 260,
      fills: [
        { type: 'SOLID', color: { r: 0.95, g: 0.95, b: 0.95, a: 1 }, visible: true, opacity: 1 }
      ]
    })
    store.graph.createNode('FRAME', section.id, {
      name: 'Cart',
      x: 40,
      y: 60,
      width: 160,
      height: 120
    })
    store.select([section.id])
    store.requestRender()
    return section.id
  })
}

function statusOf(id: string) {
  return editor.page.evaluate((nodeId) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    return store.graph.getNode(nodeId)?.status ?? null
  }, id)
}

test('sets a status from the label on the canvas', async () => {
  const id = await createSection()
  await editor.canvas.waitForRender()
  await editor.page.evaluate((nodeId) => {
    const store = window.openPencil?.getStore?.()
    store?.setStatus([nodeId], 'ready-for-dev')
  }, id)
  expect(await statusOf(id)).toBe('ready-for-dev')

  await editor.canvas.waitForRender()
  const pill = await statusLabelCenter(editor.page, id)
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    store?.clearSelection()
  })
  await editor.canvas.click(pill.x, pill.y)
  const menu = editor.page.getByTestId('status-label-menu')
  await expect(menu).toBeVisible()
  await menu.getByRole('button', { name: 'Completed' }).click()
  expect(await statusOf(id)).toBe('completed')
  await expect(menu).toBeHidden()
})
