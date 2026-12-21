import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { getSelectedNode } from '#tests/helpers/store'

/**
 * Work in a tab that another tab replaces on screen is still there when the tab comes back. The
 * comment and uncommitted-field cases run under bun test (`tests/app/editor/tab-switch.test.ts`);
 * the code panel cannot load there, so its draft is checked in the browser.
 */
const editor = useEditorSetup()

const tabs = () => editor.page.getByTestId('tabbar-tab')
const codeEditor = () => editor.page.locator('[data-slot="code-editor"] .cm-content')

test.beforeEach(async () => {
  await editor.page.reload()
  await editor.canvas.waitForInit()
})

/** Draws a rectangle, which leaves it selected, and returns its ID. */
async function drawSelectedLayer(): Promise<string> {
  await editor.canvas.drawRect(100, 100, 200, 150)
  return expectDefined(await getSelectedNode(editor.page), 'drawn layer').id
}

/** Opens another design in front, then brings the first document back. */
async function visitAnotherTab() {
  await editor.page.getByTestId('tabbar-new').click()
  await editor.page.getByTestId('home-new-design').click()
  await expect(tabs().last()).toHaveAttribute('aria-selected', 'true')
  await tabs().first().click()
  await expect(tabs().first()).toHaveAttribute('aria-selected', 'true')
  await editor.canvas.waitForInit()
}

test('code that does not compile yet is still in the editor', async () => {
  await drawSelectedLayer()
  await editor.page.getByTestId('properties-tab-code').click()
  await expect(codeEditor()).toBeVisible()
  await codeEditor().fill('<Frame name="Half written"')
  await expect(editor.page.getByTestId('code-panel-error')).toBeVisible()

  await visitAnotherTab()
  await editor.page.getByTestId('properties-tab-code').click()
  await expect(codeEditor()).toHaveText('<Frame name="Half written"')
})
