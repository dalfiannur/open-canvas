import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import type { EditorView } from '@codemirror/view'

import type { SceneNode } from '@open-pencil/scene-graph'

import type { EditorStore } from '@/app/editor/session'
import { setDesignIssuesOnCanvas } from '@/app/settings/preferences/apply'

import { until } from '#tests/helpers/components/app-shell'
import {
  activeTags,
  afterPreview,
  caretIn,
  caretOn,
  chooseSource,
  installCodeDom,
  chooseStyling,
  infoTexts,
  layerNamed,
  lineWith,
  openCodePanel,
  replaceCode,
  replaceWord,
  warningTexts,
  useCodePanels
} from '#tests/helpers/components/code-panel'
import { uninstallDom } from '#tests/helpers/components/mount'
import { testId } from '#tests/helpers/components/settings-dialog'

beforeAll(installCodeDom)
afterAll(uninstallDom)
afterEach(() => setDesignIssuesOnCanvas(false))
const panels = useCodePanels()

const white = {
  type: 'SOLID',
  color: { r: 1, g: 1, b: 1, a: 1 },
  visible: true,
  opacity: 1
} as const

/** A card with a text and a swatch, selected, and the Code panel open on it. */
async function openCard(issues = false): Promise<{ store: EditorStore; view: EditorView }> {
  const panel = await panels.mount()
  const { store } = panel
  const card = store.graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Card',
    x: 80,
    y: 80,
    width: 320,
    height: 160,
    fills: [white]
  })
  store.graph.createNode('TEXT', card.id, {
    name: 'Fine print',
    x: 16,
    y: 16,
    width: 200,
    height: 14,
    text: 'Terms apply',
    fontSize: 10,
    fills: [{ ...white, color: { r: 0, g: 0, b: 0, a: 1 } }]
  })
  store.graph.createNode('RECTANGLE', card.id, {
    name: 'Swatch',
    x: 16,
    y: 60,
    width: 80,
    height: 60,
    fills: [{ ...white, color: { r: 0.2, g: 0.4, b: 0.9, a: 1 } }]
  })
  if (issues) setDesignIssuesOnCanvas(true)
  store.select([card.id])
  const view = await openCodePanel(panel)
  await until(() => view.state.doc.toString().includes('name="Swatch"'))
  return { store, view }
}

function focusedLayer(store: EditorStore): string | null {
  const id = store.state.codeFocusNodeId
  return id ? (store.graph.getNode(id)?.name ?? null) : null
}

/** The layer under the pointer on the canvas, which is separate from the code's layer. */
function hoveredLayer(store: EditorStore): string | null {
  const id = store.state.hoveredNodeId
  return id ? (store.graph.getNode(id)?.name ?? null) : null
}

function cardSize(store: EditorStore): string | null {
  const card = layerNamed(store, 'Card')
  return card ? `${card.width}x${card.height}` : null
}

function layerOf(store: EditorStore, name: string) {
  const layer = layerNamed(store, name)
  if (!layer) throw new Error(`${name} not found`)
  return layer
}

/** Runs a canvas edit through the store, as a Design panel or canvas gesture commits it. */
function editLayer(
  store: EditorStore,
  name: string,
  changes: Parameters<EditorStore['updateNodeWithUndo']>[1]
) {
  store.updateNodeWithUndo(layerOf(store, name).id, changes, 'Edit')
}

const text = (view: EditorView) => view.state.doc.toString()
const lineText = (view: EditorView, part: string) => lineWith(view, part).text

/** Writes like a person: a comment above the card and an expression for the swatch width. */
async function personalizeCode(view: EditorView) {
  await afterPreview(panels.panel, () => {
    view.focus()
    view.dispatch({ changes: { from: 0, insert: '// Pricing card\n' }, userEvent: 'input.type' })
    replaceWord(view, 'name="Swatch"', '80', '40 * 2')
  })
}

test('the element around the cursor marks its tags and its layer', async () => {
  const { store, view } = await openCard(true)

  caretIn(view, 'name="Swatch"')
  expect(activeTags()).toEqual(['Rectangle'])
  expect(focusedLayer(store)).toBe('Swatch')

  caretIn(view, 'name="Fine print"')
  // Both the opening and the closing tag name are marked.
  expect(activeTags()).toEqual(['Text', 'Text'])
  expect(focusedLayer(store)).toBe('Fine print')

  // Canvas hover is a separate mark: hovering another layer keeps the code's layer marked.
  store.setHoveredNode(layerOf(store, 'Swatch').id)
  expect(hoveredLayer(store)).toBe('Swatch')
  expect(focusedLayer(store)).toBe('Fine print')

  // Moves focus out of the code, as clicking anywhere else in the app does.
  testId('code-panel-copy').focus()
  await until(() => activeTags().length === 0)
  expect(focusedLayer(store)).toBeNull()
})

test('design issues are underlined on the property that causes them', async () => {
  await openCard(true)
  await until(() => warningTexts().length > 0)
  expect(warningTexts()).toEqual(['size={10}'])
})

describe('generated markup links its elements and issues to their layers', () => {
  for (const [format, swatch, finePrint] of [
    ['React', 'styles.card__swatch', 'className={styles["card__fine-print"]}'],
    ['Vue', 'class="card__swatch"', 'class="card__fine-print"'],
    ['HTML', '<div class="card__swatch">', 'class="card__fine-print"']
  ] as const) {
    test(`generated ${format} links its elements and issues to their layers`, async () => {
      const { store, view } = await openCard(true)
      await chooseSource(panels.panel, format)
      // Links by readable class names, which a stylesheet beside the markup gives its layers.
      await chooseStyling(panels.panel, 'CSS')
      await until(() => text(view).includes('card__swatch'))

      // Clicks the class, which is inside the element whatever the indentation.
      await until(() => {
        caretOn(view, swatch, 'card__swatch')
        return focusedLayer(store) === 'Swatch'
      })
      // Generated markup names each layer by its class, which carries the offending style.
      await until(() => warningTexts().length > 0)
      expect(warningTexts()).toEqual([finePrint])
    })
  }
})

test('links follow the code after a live edit', async () => {
  const { store, view } = await openCard(true)

  await afterPreview(panels.panel, () => {
    caretIn(view, 'name="Card"')
    view.dispatch({ selection: { anchor: lineWith(view, 'name="Card"').to } })
    view.dispatch({
      changes: { from: view.state.selection.main.head, insert: ' ' },
      userEvent: 'input.type'
    })
  })

  // The preview replaced the layers; the cursor must resolve to a layer that still exists.
  caretIn(view, 'name="Swatch"')
  expect(focusedLayer(store)).toBe('Swatch')
  await until(() => warningTexts().length > 0)
  expect(warningTexts()).toEqual(['size={10}'])
})

test('code edits update the layers in place', async () => {
  const { store, view } = await openCard()
  const swatchId = layerOf(store, 'Swatch').id

  replaceWord(view, 'name="Swatch"', '80', '120')

  await until(() => store.graph.getNode(swatchId)?.width === 120)
})

test('canvas edits patch code a person wrote and keep the rest as written', async () => {
  const { store, view } = await openCard()
  await personalizeCode(view)

  editLayer(store, 'Card', { width: 400 })
  editLayer(store, 'Swatch', { width: 100 })

  await until(() => lineText(view, 'name="Card"').includes('w={400}'))
  expect(text(view)).toContain('// Pricing card')
  // The width the person wrote as an expression is theirs; the canvas does not overwrite it,
  // and the code says the canvas now differs.
  expect(text(view)).toContain('w={40 * 2}')
  await until(() => infoTexts().length > 0)
  expect(infoTexts()).toEqual(['w={40 * 2}'])
})

test('rich text styled on the canvas is written into the code and kept by code edits', async () => {
  const { store, view } = await openCard()
  await personalizeCode(view)

  const styleRuns = [{ start: 6, length: 5, style: { fontWeight: 700 } }]
  editLayer(store, 'Fine print', { styleRuns })
  await until(() =>
    lineText(view, 'name="Fine print"').includes('Terms <Span weight="bold">apply</Span></Text>')
  )

  const textParagraphs: SceneNode['textParagraphs'] = [{ listType: 'UNORDERED', indentation: 1 }]
  editLayer(store, 'Fine print', { textParagraphs })
  await until(() =>
    text(view).includes('<Paragraph list="unordered">Terms <Span weight="bold">apply</Span>')
  )
  expect(text(view)).toContain('// Pricing card')

  // Code edited after that renders the text with its spans and paragraphs, not as plain text.
  await afterPreview(panels.panel, () => replaceWord(view, 'name="Card"', '320', '360'))
  expect(cardSize(store)).toBe('360x160')
  const finePrint = layerOf(store, 'Fine print')
  expect({ styleRuns: finePrint.styleRuns, textParagraphs: finePrint.textParagraphs }).toEqual({
    styleRuns,
    textParagraphs
  })
})

test('layers added or deleted on the canvas are written into the code', async () => {
  const { store, view } = await openCard()
  await personalizeCode(view)

  const card = layerOf(store, 'Card')
  const note = layerOf(store, 'Fine print')
  store.graph.createNode('ELLIPSE', card.id, { name: 'Dot', x: 200, y: 60, width: 24, height: 24 })
  store.graph.deleteNode(note.id)
  store.requestRender()

  await until(() => text(view).includes('name="Dot"') && !text(view).includes('name="Fine print"'))
  expect(text(view)).toContain('// Pricing card')

  caretIn(view, 'name="Dot"')
  expect(focusedLayer(store)).toBe('Dot')
})

test('undo reverts a code edit on the canvas and in the code', async () => {
  const { store, view } = await openCard()
  await afterPreview(panels.panel, () => replaceWord(view, 'name="Card"', '320', '360'))
  expect(cardSize(store)).toBe('360x160')

  editLayer(store, 'Card', { height: 200 })
  await until(() => lineText(view, 'name="Card"').includes('h={200}'))

  store.undoAction()
  await until(() => lineText(view, 'name="Card"').includes('h={160}'))
  store.undoAction()
  await until(() => cardSize(store) === '320x160')
  await until(() => lineText(view, 'name="Card"').includes('w={320}'))
})

test('a value written under another name is patched under that name', async () => {
  const { store, view } = await openCard()
  // The person renames `w` to `width`, which Design JSX also accepts.
  await afterPreview(panels.panel, () => replaceWord(view, 'name="Card"', 'w', 'width'))

  editLayer(store, 'Card', { width: 400 })

  await until(() => lineText(view, 'name="Card"').includes('width={400}'))
  expect(lineText(view, 'name="Card"')).not.toContain(' w={')
})

test('reordering layers on the canvas moves their elements and keeps them linked', async () => {
  const { store, view } = await openCard()
  await personalizeCode(view)
  // The cursor sits in the swatch element, which the reorder is about to move.
  caretIn(view, 'name="Swatch"')

  const swatch = layerOf(store, 'Swatch')
  if (!swatch.parentId) throw new Error('Swatch not found')
  store.graph.insertChildAt(swatch.id, swatch.parentId, 0)
  store.requestRender()

  await until(() => text(view).indexOf('name="Swatch"') < text(view).indexOf('name="Fine print"'))
  expect(text(view)).toContain('// Pricing card')
  expect(text(view)).toContain('w={40 * 2}')

  // The cursor moved with its element and still marks the swatch.
  const active = document.querySelector('[data-slot="code-editor"] .cm-activeLine')
  expect(active?.textContent).toContain('name="Swatch"')
  expect(focusedLayer(store)).toBe('Swatch')
})

/** The code of the card with `changes` made to its text, which replaces all of the editor's code. */
async function rewriteCode(view: EditorView, change: (code: string) => string, size: string) {
  replaceCode(view, change(text(view)))
  // Replacing all the code links it again once its preview applies, shown by the new height.
  await until(() => cardSize(panels.panel.store) === size)
}
const taller = (code: string) => code.replace(/(name="Card"[^>]*?) h=\{160\}/, '$1 h={170}')

test('a value written inside style is patched there in its own format', async () => {
  const { store, view } = await openCard()
  await rewriteCode(
    view,
    (code) =>
      taller(code).replace(/(name="Card"[^>]*?) w=\{320\}/, "$1 style={{ width: '320px' }}"),
    '320x170'
  )

  editLayer(store, 'Card', { width: 400 })

  await until(() => lineText(view, 'name="Card"').includes("style={{ width: '400px' }}"))
  expect(lineText(view, 'name="Card"')).not.toContain(' w={')
})

test('a reorder that cannot move the code still writes layers added with it', async () => {
  const { store, view } = await openCard()
  // Two children on one line cannot be moved as blocks of their own.
  await rewriteCode(
    view,
    (code) => taller(code).replace(/<\/Text>\n\s*<Rectangle/, '</Text> <Rectangle'),
    '320x170'
  )

  const swatch = layerOf(store, 'Swatch')
  if (!swatch.parentId) throw new Error('Swatch not found')
  store.graph.insertChildAt(swatch.id, swatch.parentId, 0)
  store.graph.createNode('ELLIPSE', swatch.parentId, { name: 'Dot', width: 24, height: 24 })
  store.requestRender()

  await until(() => text(view).includes('name="Dot"'))
  await until(() => infoTexts().length > 0)
  expect(infoTexts()).toEqual(['Frame'])
})

test('a canvas edit right after replacing all the code survives its preview', async () => {
  const { store, view } = await openCard()
  replaceCode(view, taller(text(view)))
  // Before the preview runs, the replaced code has no links to patch.
  editLayer(store, 'Card', { width: 400 })

  await until(() => cardSize(store) === '400x170')
  await until(() => lineText(view, 'name="Card"').includes('w={400}'))
  expect(lineText(view, 'name="Card"')).toContain('h={170}')

  // The edit applied again belongs to the code's undo step, which leaves the canvas edit.
  store.undoAction()
  await until(() => cardSize(store) === '400x160')
})

test('code follows a value while it is dragged and goes back when the drag is cancelled', async () => {
  const { store, view } = await openCard()
  const card = layerOf(store, 'Card')

  const preview = store.beginNodePreview('Resize')
  preview.update(card.id, { width: 360 })
  await until(() => text(view).includes('w={360}'))
  preview.cancel()
  await until(() => text(view).includes('w={320}'))
})

test('a canvas edit while replaced code does not render survives the corrected code', async () => {
  const { store, view } = await openCard()
  const valid = taller(text(view))
  replaceCode(view, `${valid}\n<Frame`)
  await until(() => testId('code-panel-status').getAttribute('data-tone') === 'error')
  expect(testId('code-panel-status').textContent.trim()).toBe('Preview failed')

  editLayer(store, 'Card', { width: 400 })
  replaceCode(view, valid)

  await until(() => cardSize(store) === '400x170')
  await until(() => lineText(view, 'name="Card"').includes('w={400}'))
})

test('a canvas edit made as replaced code fails to render survives the corrected code', async () => {
  const { store, view } = await openCard()
  const valid = taller(text(view))
  replaceCode(view, `${valid}\n<Frame`)
  // Before the preview of the code runs, which fails and hands the edit to the next one.
  editLayer(store, 'Card', { width: 400 })
  await until(() => testId('code-panel-status').getAttribute('data-tone') === 'error')
  replaceCode(view, valid)

  await until(() => cardSize(store) === '400x170')
  await until(() => lineText(view, 'name="Card"').includes('w={400}'))
})
