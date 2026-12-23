import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const editor = useEditorSetup()

function getPages() {
  return editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    return store.graph.getPages().map((p) => ({ id: p.id, name: p.name }))
  })
}

function pageRows() {
  return editor.page.getByTestId('pages-row')
}

test('dragging a page row reorders pages', async () => {
  const currentPageId = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    while (store.graph.getPages().length < 3) store.addPage()
    for (const [index, page] of store.graph.getPages().entries()) {
      store.renamePage(page.id, `Order ${index + 1}`)
    }
    const page = store.graph.getPages()[1]
    if (!page) throw new Error('Expected at least two pages')
    store.switchPage(page.id)
    return page.id
  })
  await editor.canvas.waitForRender()

  await pageRows()
    .first()
    .dragTo(pageRows().nth(2), {
      targetPosition: { x: 12, y: 18 }
    })
  await editor.canvas.waitForRender()

  const pages = await getPages()
  const names = pages.map((page) => page.name)
  const currentAfterReorder = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    return store.state.currentPageId
  })

  expect(names).toEqual(['Order 2', 'Order 3', 'Order 1'])
  expect(currentAfterReorder).toBe(currentPageId)

  editor.canvas.assertNoErrors()
})
