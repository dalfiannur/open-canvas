import type * as ThemeModule from '@/app/shell/theme'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import {
  getCodeNodeSummaries,
  getFirstSelectedNodeId,
  getUndoLabel,
  hasNode,
  waitForNode
} from '#tests/helpers/code-panel'
import { pageModule } from '#tests/helpers/runner/browser/handle'

const editor = useEditorSetup('/?test')

test.beforeEach(async () => {
  await editor.page.reload()
  await editor.canvas.waitForInit()
})

function codeTab() {
  return editor.page.getByTestId('properties-tab-code')
}

function designTab() {
  return editor.page.getByTestId('properties-tab-design')
}

function codePanel() {
  return editor.page.getByTestId('code-panel-root')
}

function codeEditor() {
  return editor.page.locator('[data-slot="code-editor"] .cm-content')
}

/** Opens the editor; with nothing selected that means choosing to write new Design JSX. */
async function openCodePanel() {
  await codeTab().click()
  const writeJSX = codePanel().getByRole('button', { name: 'Write JSX' })
  await expect(codeEditor().or(writeJSX)).toBeVisible()
  if (await writeJSX.isVisible()) await writeJSX.click()
  await expect(codeEditor()).toBeVisible()
}

async function selectSource(label: string) {
  await editor.page.getByTestId('code-panel-source').click()
  await editor.page.getByRole('option', { name: label }).click()
}

test("invalid-code diagnostics are drawn in the theme's error colour", async () => {
  await openCodePanel()
  await codeEditor().fill('<Frame>')
  const errorAlert = editor.page.getByTestId('code-panel-error')
  await expect(errorAlert).toBeVisible()
  await expect(errorAlert).toHaveCSS('color', 'rgb(250, 133, 133)')

  const themeModule = await pageModule<typeof ThemeModule>(editor.page, '/src/app/shell/theme.ts')
  await themeModule.evaluate(async (themeModule) => {
    themeModule.useAppTheme().setTheme('light')
  })
  await editor.page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  await expect(errorAlert).toHaveCSS('color', 'rgb(185, 28, 28)')
})

test('HTML/CSS live preview commits as one undoable session', async () => {
  await editor.canvas.drawRect(80, 80, 120, 90)
  const originalId = await getFirstSelectedNodeId(editor.page)
  await openCodePanel()
  await selectSource('HTML')
  await codeEditor().fill('<div style="width: 180px; height: 90px">First</div>')
  await expect.poll(() => hasNode(editor.page, originalId)).toBe(false)
  await codeEditor().fill('<div style="width: 220px; height: 110px">Final</div>')
  await expect(editor.page.getByTestId('code-panel-status')).toContainText('Updated live')
  await expect(editor.page.getByTestId('code-panel-status')).toHaveAttribute('data-tone', 'success')

  await designTab().click()
  await expect.poll(() => getUndoLabel(editor.page)).toBe('Edit HTML/CSS')
  await editor.page.keyboard.press('ControlOrMeta+z')
  await waitForNode(editor.page, originalId)
  expect(await hasNode(editor.page, originalId)).toBe(true)
  await editor.page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(() => hasNode(editor.page, originalId)).toBe(false)
})

test('HTML/CSS live reloads the canvas', async () => {
  await openCodePanel()
  await selectSource('HTML')
  await codeEditor().fill(
    '<style>.card { width: 240px; height: 120px; background: red; }</style><div class="card">Hello</div>'
  )
  await expect(editor.page.getByTestId('code-panel-status')).toContainText('Updated live')
  const importedNodes = await getCodeNodeSummaries(editor.page)
  expect(importedNodes.some((node) => node.type !== 'DOCUMENT' && node.type !== 'PAGE')).toBe(true)
})

async function selectStyling(label: string) {
  await editor.page.getByTestId('code-panel-styling').getByRole('button', { name: label }).click()
}

test('Tailwind is the default styling, HTML is written with its utilities, and a stylesheet choice is remembered', async () => {
  await editor.canvas.drawRect(100, 100, 200, 150)
  await openCodePanel()
  // Nothing chosen yet: components are styled with Tailwind, as the canvas shows them.
  await selectSource('React')
  await expect(codeEditor()).toContainText(
    /\/\/ (\w+)\.tsx.*className=\{\[\s*"[^"]*w-50 h-\[150px\]/
  )
  await selectSource('HTML')
  // Written HTML is built with Tailwind's utilities, as the canvas shows them.
  await codeEditor().fill('<div class="w-60 h-30 p-4 bg-red-500">Tailwind</div>')
  await expect
    .poll(() => getCodeNodeSummaries(editor.page))
    .toContainEqual(expect.objectContaining({ width: 240, height: 120 }))

  await selectSource('Vue')
  await selectStyling('CSS')
  await editor.page.reload()
  await editor.canvas.waitForInit()
  await editor.canvas.drawRect(100, 100, 200, 150)
  await openCodePanel()
  await selectSource('Vue')
  await expect(codeEditor()).toContainText('<style scoped>')
  // Back to the default, which the other tests here read code in.
  await selectStyling('Tailwind')
})

test('copy button works and shows confirmation', async () => {
  await openCodePanel()
  await editor.page.getByTestId('code-panel-copy').click()
  await expect(editor.page.getByTestId('code-panel-copy')).toContainText('Copied')
})
