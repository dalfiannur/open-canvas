import { afterAll, beforeAll, expect, test } from 'bun:test'

import { currentCompletions } from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'

import { propertiesTab } from '@/app/ai/chat/panel'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import SpecSection from '@/components/spec/SpecSection.vue'

import { until } from '#tests/helpers/components/app-shell'
import { cursorToEnd, typeText } from '#tests/helpers/components/code-editor'
import {
  caretOn,
  codeView,
  installCodeDom,
  lineWith,
  panelError,
  replaceCode,
  useCodePanels
} from '#tests/helpers/components/code-panel'
import { mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import { testId } from '#tests/helpers/components/settings-dialog'

beforeAll(installCodeDom)
afterAll(uninstallDom)
const panels = useCodePanels()

const text = (view: EditorView) => view.state.doc.toString()

/** Places a spec of `markdown` at a page point, selected alone unless `select` is false; its ID. */
async function place(
  store: EditorStore,
  markdown: string,
  at = { x: 0, y: 0 },
  select = true
): Promise<string> {
  const spec = await store.placeSpecMarkdown(store.state.currentPageId, at, markdown)
  store.select(select ? [spec.id] : [])
  return spec.id
}

/** The words of a spec's block layers, in order. */
function texts(specId: string): string[] {
  return panels.panel.store.graph.getChildren(specId).map((block) => block.text)
}

/** Places a spec of `markdown` and shows its Markdown in the Code panel. */
async function openMarkdown(
  markdown: string,
  prepare?: (store: EditorStore) => void | Promise<void>
): Promise<{ specId: string; view: EditorView }> {
  const panel = await panels.mount()
  await prepare?.(panel.store)
  const specId = await place(panel.store, markdown)
  const view = await codeView(panel)
  await until(() => testId('code-panel-source').textContent.trim() === 'Markdown')
  // The spec's own Markdown, not the Design JSX the panel showed before it switched, which names it.
  await until(() => text(view).startsWith(markdown.split('\n')[0]))
  return { specId, view }
}

function typeAtEnd(view: EditorView, words: string) {
  cursorToEnd(view)
  typeText(view, words)
}

/** The layer the code editor's cursor marks on the canvas, or null. */
const codeFocus = () => panels.panel.store.state.codeFocusNodeId

test("a spec's Markdown edits live in the Code tab, as one undo step", async () => {
  const { specId, view } = await openMarkdown('# Title\n\nWords\n')
  expect(text(view)).toContain('# Title')
  typeAtEnd(view, '\n\nMore words')
  await until(() => texts(specId).join('|') === 'Title|Words|More words')
  typeText(view, ', typed on')
  await until(() => texts(specId).join('|') === 'Title|Words|More words, typed on')

  // The whole session goes back in one step.
  panels.panel.store.undoAction()
  await until(() => texts(specId).join('|') === 'Title|Words')
})

test("an edit of the spec from elsewhere comes into the Code tab's Markdown", async () => {
  const { specId, view } = await openMarkdown('# Title\n\nWords\n')
  expect(text(view)).toContain('Words')
  await panels.panel.store.setSpecMarkdown(specId, '# Title\n\nChanged elsewhere\n')
  await until(() => text(view).includes('Changed elsewhere'))
})

/** The labels the editor offers for what was just typed. */
function completions(view: EditorView): string[] {
  return currentCompletions(view.state).map((completion) => completion.label)
}

test('typing :: completes the blocks a spec draws', async () => {
  const { view } = await openMarkdown('# Title\n')
  typeAtEnd(view, '\n\n::ins')
  await until(() => completions(view).includes('instance'))
})

test('a token completes the document variables and a table its collections', async () => {
  const { view } = await openMarkdown('# Title\n', ({ graph }) => {
    const collection = graph.createCollection('Palette')
    graph.createVariable('brand/ink', 'COLOR', collection.id, { r: 0, g: 0, b: 0, a: 1 })
  })
  typeAtEnd(view, '\n\nInk is :tok')
  await until(() => completions(view).includes(':token'))
  // The token is typed whole and its name completed.
  typeText(view, 'en{name="brand')
  await until(() => completions(view).includes('brand/ink'))
  cursorToEnd(view)
  typeText(view, '\n\n::tokens{collection="Pal')
  await until(() => completions(view).includes('Palette'))
})

test('the block around the cursor marks the layer that draws it on the canvas', async () => {
  const { specId, view } = await openMarkdown('# Title\n\nWords\non two lines\n\n- one\n- two\n')
  await until(() => text(view).includes('on two lines'))
  const [title, words, list] = panels.panel.store.graph.getChildren(specId).map((block) => block.id)

  caretOn(view, 'on two lines', 'on two lines')
  await until(() => codeFocus() === words)
  view.dispatch({ selection: { anchor: 0 } })
  await until(() => codeFocus() === title)
  view.dispatch({ selection: { anchor: lineWith(view, '- two').from } })
  await until(() => codeFocus() === list)

  // A block typed in marks its layer once the spec draws it.
  typeAtEnd(view, '\n> A quote')
  const quote = () => panels.panel.store.graph.getChildren(specId).at(3)?.id ?? null
  await until(() => quote() !== null)
  await until(() => codeFocus() === quote())
})

test('Markdown typed for one spec is applied to it, though another spec is selected before', async () => {
  let second = ''
  const { view, specId: first } = await openMarkdown('# First\n', async (store) => {
    second = await place(store, '# Second\n', { x: 900, y: 0 }, false)
  })
  typeAtEnd(view, '\n\nTyped for the first')
  // Selected at once, before the typing would apply.
  panels.panel.store.select([second])
  await until(() => texts(first).join('|') === 'First|Typed for the first')
  expect(texts(second)).toEqual(['Second'])
  await until(() => text(view).includes('# Second'))
  expect(text(view)).not.toContain('Typed for the first')
})

test("typing still being applied keeps another block's change made elsewhere", async () => {
  const { specId, view } = await openMarkdown('# Title\n\nWords\n')
  expect(text(view)).toContain('Words')
  caretOn(view, 'Words', 'Words')
  view.dispatch({ selection: { anchor: lineWith(view, 'Words').to } })
  typeText(view, ' typed here')
  // Before the typing applies, as a collaborator's edit of the title would arrive.
  await panels.panel.store.setSpecMarkdown(specId, '# Title changed elsewhere\n\nWords\n')
  await until(() => texts(specId).join('|') === 'Title changed elsewhere|Words typed here')
  await until(() => text(view).includes('# Title changed elsewhere'))
  expect(text(view)).toContain('Words typed here')
})

test('Markdown its spec refuses stays with that spec, though another is selected, until edited', async () => {
  let second = ''
  const { view, specId: first } = await openMarkdown('# First\n', async (store) => {
    second = await place(store, '# Second\n', { x: 900, y: 0 }, false)
  })
  cursorToEnd(view)
  // Past the length a spec's Markdown may have.
  view.dispatch({
    changes: { from: view.state.doc.length, insert: 'x'.repeat(1_000_001) },
    userEvent: 'input.paste'
  })
  panels.panel.store.select([second])
  await until(() => panelError()?.textContent.includes('at most') === true)
  expect(text(view)).not.toContain('# Second')
  expect(texts(first)).toEqual(['First'])
  expect(texts(second)).toEqual(['Second'])

  // Taking the extra text out applies to the first spec, then the panel shows the second.
  replaceCode(view, '# First, edited\n')
  await until(() => texts(first).join('|') === 'First, edited')
  await until(() => text(view).includes('# Second'))
})

test("a spec's Edit Markdown button opens the Code tab", async () => {
  const store = createEditorStore()
  const spec = await store.placeSpecMarkdown(store.state.currentPageId, { x: 0, y: 0 }, '# Title\n')
  store.select([spec.id])
  const section = await mountInStore(SpecSection, { nodeId: spec.id }, store)
  try {
    propertiesTab.value = 'design'
    testId('spec-edit-markdown').click()
    // Read again: the assignment above narrowed what the ref holds.
    const shown = () => propertiesTab.value
    expect(shown()).toBe('code')
  } finally {
    section.unmount()
  }
})
