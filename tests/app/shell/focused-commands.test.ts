import { afterAll, afterEach, beforeAll, expect, test, vi } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'
import type { EditorCommandId } from '@open-pencil/vue/editor/commands'

import type { EditorStore } from '@/app/editor/active-store'
import { runFocusedCommand } from '@/app/shell/commands/focused'

import { installDom, uninstallDom } from '#tests/helpers/components/mount'

/** What the page's `execCommand` was asked for: the field's own edits, which a browser carries out. */
let native: string[] = []
let originalExecCommand: typeof document.execCommand
beforeAll(() => {
  installDom()
  originalExecCommand = document.execCommand
  document.execCommand = (command: string) => {
    native.push(command)
    return true
  }
})
afterAll(async () => {
  document.execCommand = originalExecCommand
  await uninstallDom()
})
afterEach(() => {
  native = []
  document.body.replaceChildren()
})

const selectAllInCanvasText = vi.fn()
const store = asDouble<EditorStore>({
  textEditor: { selectAll: selectAllInCanvasText },
  requestRender: () => undefined
})

/** Runs a command as the native menu does, and returns the commands that reached the editor. */
function runAsNativeMenu(id: EditorCommandId): string[] {
  const ran: string[] = []
  runFocusedCommand(store, (command) => ran.push(command), id)
  return ran
}

function focus(element: HTMLElement): HTMLElement {
  document.body.append(element)
  element.focus()
  expect(document.activeElement).toBe(element)
  return element
}

function textField(): HTMLInputElement {
  return focus(document.createElement('input')) as HTMLInputElement
}

test('Select All, Undo and Redo from the menu are the focused text field’s own edits', () => {
  textField()

  expect(runAsNativeMenu('selection.selectAll')).toEqual([])
  expect(runAsNativeMenu('edit.undo')).toEqual([])
  expect(runAsNativeMenu('edit.redo')).toEqual([])

  // Nothing reaches the document; the field is asked to select, undo and redo, in that order.
  expect(native).toEqual(['selectAll', 'undo', 'redo'])
})

test('Undo and Redo from the menu reach an editor that keeps its own history', () => {
  // As CodeMirror's history() does: it answers the browser's history input events itself.
  const field = document.createElement('div')
  field.contentEditable = 'true'
  const history: string[] = []
  field.addEventListener('beforeinput', (event) => {
    if (!event.inputType.startsWith('history')) return
    event.preventDefault()
    history.push(event.inputType)
  })
  focus(field)

  expect(runAsNativeMenu('edit.undo')).toEqual([])
  expect(runAsNativeMenu('edit.redo')).toEqual([])

  expect(history).toEqual(['historyUndo', 'historyRedo'])
  // The native history edits must not also run once the editor took the event.
  expect(native).toEqual([])
})

test('canvas commands wait while a text field has focus, view commands do not', () => {
  textField()

  expect(runAsNativeMenu('selection.duplicate')).toEqual([])
  expect(runAsNativeMenu('selection.group')).toEqual([])
  expect(runAsNativeMenu('view.zoomFit')).toEqual(['view.zoomFit'])
  expect(native).toEqual([])
})

test('menu commands act on the document when the canvas has focus', () => {
  const canvas = document.createElement('canvas')
  canvas.tabIndex = 0
  focus(canvas)

  expect(runAsNativeMenu('selection.selectAll')).toEqual(['selection.selectAll'])
  expect(runAsNativeMenu('edit.undo')).toEqual(['edit.undo'])
  expect(native).toEqual([])
})

test('a page field keeps its edits while a canvas text edit stays open', () => {
  // In the canvas text editor, Select All selects its text and leaves the document alone.
  // The hidden textarea the canvas types its text through, as the canvas marks it.
  const canvasText = document.createElement('textarea')
  canvasText.setAttribute('data-canvas-text-input', '')
  focus(canvasText)
  expect(runAsNativeMenu('selection.selectAll')).toEqual([])
  expect(selectAllInCanvasText).toHaveBeenCalledTimes(1)
  expect(native).toEqual([])

  // Focus leaves for a page field; the text edit stays open behind it.
  document.body.replaceChildren()
  textField()
  expect(runAsNativeMenu('selection.duplicate')).toEqual([])
  expect(runAsNativeMenu('edit.undo')).toEqual([])
  // Undo is the field's own, and the canvas text editor was not asked again.
  expect(native).toEqual(['undo'])
  expect(selectAllInCanvasText).toHaveBeenCalledTimes(1)
})
