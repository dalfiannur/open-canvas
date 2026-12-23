import type { Page } from '@playwright/test'

/**
 * Saves the active document to `name` in the page's origin private file system, as Save As does
 * with the file the person picks. Its handle is a real one: written in place, read again without
 * asking, and kept in IndexedDB, so a library published from it is found from other tabs.
 */
export async function saveToOriginFile(page: Page, name: string): Promise<void> {
  await page.evaluate(async (fileName) => {
    const original = window.showSaveFilePicker
    window.showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle(fileName, { create: true })
    try {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      if (!(await store.saveFigFileAs())) throw new Error(`Could not save ${fileName}`)
    } finally {
      window.showSaveFilePicker = original
    }
  }, name)
}
