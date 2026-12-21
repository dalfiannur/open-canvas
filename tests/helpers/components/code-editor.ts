import { EditorView } from '@codemirror/view'

import { expectDefined } from '@open-pencil/test-support/assert'

/** The CodeMirror view of the editor named `label`, which its content element carries as its name. */
export function editorViewNamed(label: string): { view: EditorView; content: HTMLElement } {
  const content = expectDefined(
    [...document.querySelectorAll<HTMLElement>('.cm-content')].find(
      (element) => element.getAttribute('aria-label') === label
    ),
    `editor named "${label}"`
  )
  return { view: expectDefined(EditorView.findFromDOM(content), 'editor view'), content }
}

/** Puts the cursor at the end of the document, as Ctrl+End does. */
export function cursorToEnd(view: EditorView): void {
  view.focus()
  view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true })
}

/**
 * Types `text` as a person does: each character goes first to the editor's input handlers, such
 * as the one that closes a brace, and is inserted as typed text where none takes it, which is what
 * the editor's own reading of the keyboard does.
 */
export function typeText(view: EditorView, text: string): void {
  for (const char of text) {
    const { from, to } = view.state.selection.main
    const handled = view.state
      .facet(EditorView.inputHandler)
      .some((handler) => handler(view, from, to, char, () => view.state.update({})))
    if (!handled) {
      view.dispatch(view.state.replaceSelection(char), {
        userEvent: 'input.type',
        scrollIntoView: true
      })
    }
  }
}
