import type { EditorCommandId } from '@open-pencil/vue/editor/commands'

import type { runFocusedCommand } from '@/app/shell/commands/focused'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { pageModule } from '#tests/helpers/runner/browser/handle'

const editor = useEditorSetup()

type FocusedCommands = { runFocusedCommand: typeof runFocusedCommand }

/** Runs a command as the native menu does, and returns the commands that reached the editor. */
async function runAsNativeMenu(id: EditorCommandId): Promise<string[]> {
  const focusedModule = await pageModule<FocusedCommands>(
    editor.page,
    '/src/app/shell/commands/focused.ts'
  )
  return focusedModule.evaluate(async (commands, id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    const ran: string[] = []
    commands.runFocusedCommand(store, (command) => ran.push(command), id)
    return ran
  }, id)
}

async function focusTextField(value: string) {
  await editor.page.evaluate((value) => {
    const field = document.createElement('input')
    field.dataset.testId = 'focused-command-field'
    field.value = value
    document.body.append(field)
  }, value)
  const field = editor.page.getByTestId('focused-command-field')
  await field.focus()
  return field
}

test.afterEach(async () => {
  await editor.page.evaluate(() =>
    document.querySelector('[data-test-id="focused-command-field"]')?.remove()
  )
})

test('Select All and Undo from the menu edit a focused text field', async () => {
  const field = await focusTextField('')
  await field.pressSequentially('hello world')

  expect(await runAsNativeMenu('selection.selectAll')).toEqual([])
  expect(
    await field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])
  ).toEqual([0, 11])

  expect(await runAsNativeMenu('edit.undo')).toEqual([])
  await expect(field).toHaveValue('')
  expect(await runAsNativeMenu('edit.redo')).toEqual([])
  await expect(field).toHaveValue('hello world')
})

// Routing of the menu's commands by focus is in tests/app/shell/focused-commands.test.ts; these two
// need the webview's own selection, typing and undo.
test('a page field keeps its edits while a canvas text edit stays open', async () => {
  await editor.canvas.selectTool('text')
  await editor.canvas.click(300, 300)
  await editor.page.keyboard.type('Hi')
  // In the canvas text editor, Select All selects its text and leaves the document alone.
  expect(await runAsNativeMenu('selection.selectAll')).toEqual([])

  // Focus leaves for a page field; the text edit stays open behind it.
  const field = await focusTextField('')
  await field.pressSequentially('abc')

  expect(await runAsNativeMenu('selection.duplicate')).toEqual([])
  expect(await runAsNativeMenu('edit.undo')).toEqual([])
  await expect(field).toHaveValue('')
})
