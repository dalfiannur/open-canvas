import type { Page } from '@playwright/test'

import type * as DemoDocument from '@/app/demo/document'

import { pageModule } from '#tests/helpers/runner/browser/handle'

export async function waitForDemo(page: Page) {
  await page.waitForFunction(() => {
    const store = window.openCanvas?.getStore?.()
    return (
      store?.graph.getNode(store.state.currentPageId)?.name === 'Tour' &&
      store.state.preparation === null
    )
  })
}

/** Opens the tour as `/demo` does. Load the page with `?test`, so the app does not open it itself. */
export async function openTour(page: Page) {
  const documentModule = await pageModule<typeof DemoDocument>(page, '/src/app/demo/document.ts')
  await documentModule.evaluate(async ({ openDemoDocument }) => {
    const store = window.openCanvas?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    if (!(await openDemoDocument(store))) throw new Error('The tour did not open')
  })
  await waitForDemo(page)
}
