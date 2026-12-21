import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { reactive } from 'vue'

import { until } from '#tests/helpers/components/app-shell'
import { cursorToEnd, typeText } from '#tests/helpers/components/code-editor'
import {
  chooseSource,
  installCodeDom,
  chooseStyling,
  codeContent,
  codeView,
  drawRectangle,
  layerNamed,
  openCodePanel,
  panelError,
  panelStatus,
  previewLinks,
  replaceCode,
  useCodePanels
} from '#tests/helpers/components/code-panel'
import { pressKey } from '#tests/helpers/components/interact'
import { uninstallDom } from '#tests/helpers/components/mount'
import { maybeTestId, testId } from '#tests/helpers/components/settings-dialog'

beforeAll(installCodeDom)
afterAll(uninstallDom)
const panels = useCodePanels()
const mount = (props: Record<string, unknown> = {}) => panels.mount(props)

const docText = (view: { state: { doc: { toString(): string } } }) => view.state.doc.toString()

test('inactive Code tab defers JSX generation for large selections', async () => {
  const props = reactive({ active: false })
  const { store, settle } = await mount(props)
  const ids: string[] = []
  for (let frameIndex = 0; frameIndex < 20; frameIndex++) {
    const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: `Frame ${frameIndex}`
    })
    ids.push(frame.id)
    for (let childIndex = 0; childIndex < 50; childIndex++) {
      store.graph.createNode('RECTANGLE', frame.id, { name: `Child ${childIndex}` })
    }
  }
  store.select(ids)
  await settle()
  // The hidden Code tab writes no JSX for the selection until it is opened.
  const view = await codeView(panels.panel)
  expect(document.querySelectorAll('[data-slot="code-editor"] .cm-content')).toHaveLength(1)
  expect(docText(view)).not.toContain('Frame')
  props.active = true
  await until(() => docText(view).includes('Frame'))
})

test('shows one editor with line numbers and no import form', async () => {
  await openCodePanel(await mount())
  const root = testId('code-panel-root')
  expect(root.querySelectorAll('[data-slot="code-editor"]')).toHaveLength(1)
  expect(root.querySelector('.cm-lineNumbers')).not.toBeNull()
  expect(root.querySelectorAll('textarea')).toHaveLength(0)
  expect(
    [...root.querySelectorAll('button')].filter((b) => /^Import$/.test(b.textContent.trim()))
  ).toHaveLength(0)
})

test('desktop exposes one Code panel and one editor', async () => {
  await openCodePanel(await mount())
  expect(document.querySelectorAll('[data-test-id="code-panel-root"]')).toHaveLength(1)
  expect(testId('code-panel-root').querySelectorAll('.cm-editor')).toHaveLength(1)
})

test('live previews Design JSX and keeps one undo transaction', async () => {
  const props = reactive({ active: true })
  const { store } = await mount(props)
  const originalId = drawRectangle(store, 100, 100, 200, 150)
  const view = await openCodePanel(panels.panel)
  replaceCode(view, '<Frame name="Live JSX" w={320} h={180} fill="#ffffff" />')
  await until(() => layerNamed(store, 'Live JSX') !== undefined)
  replaceCode(view, '<Frame name="Live JSX final" w={360} h={180} fill="#ffffff" />')
  await until(
    () => layerNamed(store, 'Live JSX final') !== undefined && panelStatus() === 'Updated live'
  )

  // Leaving the Code tab commits the session.
  props.active = false
  await panels.panel.settle()
  expect(view.hasFocus).toBe(false)
  store.undoAction()
  expect(store.graph.getNode(originalId)).toBeDefined()
  expect(layerNamed(store, 'Live JSX final')).toBeUndefined()
})

test('previews several roots in one render, each where its layer was', async () => {
  const { store } = await mount()
  const size = { width: 80, height: 40 }
  const left = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 100,
    y: 80,
    ...size
  })
  const right = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 400,
    y: 80,
    ...size
  })
  store.select([left.id, right.id])
  const view = await openCodePanel(panels.panel)
  const code = (width: number) =>
    [
      '<>',
      `  <Frame name="Start" w={${width}} h={100} />`,
      `  <Frame name="Done" w={${width}} h={100} />`,
      '  <Connector from="Start" to="Done" />',
      '  <Instance name="Card copy" of={card} />',
      '  <Component ref={card} name="Card" w={100} h={50} />',
      '</>'
    ].join('\n')
  const preview = async (width: number) => {
    replaceCode(view, `const card = ref()\nreturn ${code(width)}`)
    await until(() => previewLinks(store, ['Start']).layers.Start?.width === width)
    await until(() => panelStatus() === 'Updated live')
    return previewLinks(store, ['Start', 'Done', 'Card', 'Card copy'])
  }

  const first = await preview(200)
  expect(first.layers.Start).toMatchObject({ x: 100, y: 80 })
  expect(first.layers.Done).toMatchObject({ x: 400, y: 80 })
  expect(first.connectorEnds).toEqual([[first.layers.Start.id, first.layers.Done.id]])
  expect(first.layers['Card copy'].componentId).toBe(first.layers.Card.id)

  // The second edit updates those layers in place, so links must follow them.
  const second = await preview(240)
  expect(second.layers.Start).toMatchObject({ id: first.layers.Start.id, x: 100, y: 80 })
  expect(second.layers.Done).toMatchObject({ id: first.layers.Done.id, x: 400, y: 80 })
  expect(second.connectorEnds).toEqual([[first.layers.Start.id, first.layers.Done.id]])
  expect(second.layers['Card copy'].componentId).toBe(second.layers.Card.id)
})

test('keeps a root where the code places it, and puts one that is not placed where its layer was', async () => {
  const { store } = await mount()
  drawRectangle(store, 100, 80, 80, 40)
  const view = await openCodePanel(panels.panel)
  replaceCode(view, '<Frame name="Placed" x={500} y={300} w={50} h={50} />')
  await until(() => layerNamed(store, 'Placed') !== undefined)
  expect(layerNamed(store, 'Placed')).toMatchObject({ x: 500, y: 300 })
  replaceCode(view, '<Frame name="Unplaced" w={50} h={50} />')
  await until(() => layerNamed(store, 'Unplaced') !== undefined)
  expect(layerNamed(store, 'Unplaced')).toMatchObject({ x: 100, y: 80 })
})

test('Ctrl+Z edits the CodeMirror draft before touching the canvas transaction', async () => {
  const view = await openCodePanel(await mount())
  const initial = docText(view)
  cursorToEnd(view)
  typeText(view, '\n// local draft')
  expect(docText(view)).toContain('local draft')
  pressKey(view.contentDOM, 'KeyZ', { key: 'z', ctrlKey: true })
  expect(docText(view)).not.toContain('local draft')
  expect(docText(view)).toBe(initial)
})

test('keeps the last valid preview while showing invalid-code diagnostics', async () => {
  const { store } = await mount()
  const view = await openCodePanel(panels.panel)
  replaceCode(view, '<Frame name="Last valid" />')
  await until(() => layerNamed(store, 'Last valid') !== undefined)
  replaceCode(view, '<Frame>')
  await until(() => panelError() !== null)
  expect(panelError()?.getAttribute('role')).toBe('alert')
  expect(layerNamed(store, 'Last valid')).toBeDefined()
})

test('Reset restores generated source and original canvas state', async () => {
  const { store } = await mount()
  const originalId = drawRectangle(store, 100, 100, 200, 150)
  const view = await openCodePanel(panels.panel)
  replaceCode(view, '<Frame name="Reset preview" />')
  await until(() => layerNamed(store, 'Reset preview') !== undefined)
  await panels.panel.settle()
  expect(testId('code-panel-reset').querySelectorAll('icon-lucide-rotate-ccw')).toHaveLength(1)
  testId('code-panel-reset').click()
  await until(() => store.graph.getNode(originalId) !== undefined)
  expect(docText(view)).toContain('Rectangle')
})

test('switching source formats commits the current live session', async () => {
  const { store } = await mount()
  const originalId = drawRectangle(store, 90, 90, 140, 100)
  const view = await openCodePanel(panels.panel)
  replaceCode(view, '<Frame name="Committed on switch" />')
  await until(() => layerNamed(store, 'Committed on switch') !== undefined)
  await chooseSource(panels.panel, 'HTML')
  await until(() => docText(view).includes('committed-on-switch'))
  expect(store.undo.undoLabel).toBe('Edit JSX')
  store.undoAction()
  expect(store.graph.getNode(originalId)).toBeDefined()
})

test('Reset before debounce cancels the pending preview', async () => {
  const { store } = await mount()
  const originalId = drawRectangle(store, 100, 100, 200, 150)
  const view = await openCodePanel(panels.panel)
  const before = panels.panel.frames.requests.length
  replaceCode(view, '<Frame name="Stale reset preview" />')
  await panels.panel.settle()
  testId('code-panel-reset').click()
  // Reset waits out the live preview's pause after typing, when the discarded code would have rendered.
  await until(() => maybeTestId('code-panel-reset') === null)
  expect(panels.panel.frames.requests.length).toBe(before)
  expect(store.graph.getNode(originalId)).toBeDefined()
  expect(layerNamed(store, 'Stale reset preview')).toBeUndefined()
})

test('switching source formats right after typing applies the typed code first', async () => {
  const { store } = await mount()
  const originalId = drawRectangle(store, 90, 90, 140, 100)
  const view = await openCodePanel(panels.panel)
  replaceCode(view, '<Frame name="Typed before switch" />')
  await panels.panel.settle()
  await chooseSource(panels.panel, 'HTML')
  await until(() => docText(view).includes('typed-before-switch'))
  expect(store.graph.getNode(originalId)).toBeUndefined()
  expect(store.undo.undoLabel).toBe('Edit JSX')
})

test('HTML/CSS uses the same editor as Design JSX', async () => {
  await openCodePanel(await mount())
  await chooseSource(panels.panel, 'HTML')
  expect(testId('code-panel-root').querySelectorAll('[data-slot="code-editor"]')).toHaveLength(1)
  expect(codeContent().getAttribute('aria-label')).toBe('HTML and CSS')
})

test('HTML/CSS shows the selection as markup with its stylesheet', async () => {
  const { store } = await mount()
  drawRectangle(store, 100, 100, 200, 150)
  const view = await openCodePanel(panels.panel)
  await chooseSource(panels.panel, 'HTML')
  await chooseStyling(panels.panel, 'CSS')
  // The layer's class names its rule, rather than the starter for writing new layers.
  await until(() =>
    /<style>\n\.(\S+) \{ width: 200px; height: 150px;[\s\S]*<div class="\1">/.test(docText(view))
  )
  // It stays editable, to rewrite the selection as HTML.
  expect(codeContent().getAttribute('aria-readonly')).toBe('false')
})

describe('components generated from the selection, read-only', () => {
  for (const [label, generated] of [
    ['Vue', /<!-- (\w+)\.vue -->[\s\S]*<template>[\s\S]*<\/template>/],
    ['React', /\/\/ (\w+)\.tsx[\s\S]*export function \1\(/]
  ] as const) {
    test(`${label} generates the selection as a component, read-only`, async () => {
      const { store } = await mount()
      drawRectangle(store, 100, 100, 200, 150)
      const view = await openCodePanel(panels.panel)
      await chooseSource(panels.panel, label)
      await until(() => generated.test(docText(view)))
      expect(panelStatus()).toBe('Generated, read only')
      expect(codeContent().getAttribute('aria-readonly')).toBe('true')
    })
  }
})

test('Tailwind styles generated components and HTML by default, and a stylesheet is remembered', async () => {
  const { store } = await mount()
  drawRectangle(store, 100, 100, 200, 150)
  const view = await openCodePanel(panels.panel)
  expect(maybeTestId('code-panel-styling')).toBeNull()
  await chooseSource(panels.panel, 'React')
  await until(() =>
    /\/\/ (\w+)\.tsx[\s\S]*className=\{\[\s*"[^"]*w-50 h-\[150px\]/.test(docText(view))
  )
  expect(docText(view)).not.toContain('.module.css')

  await chooseSource(panels.panel, 'HTML')
  await until(() => /^<div class="[^"]*w-50 h-\[150px\]/.test(docText(view)))
  expect(docText(view)).not.toContain('<style>')

  await chooseSource(panels.panel, 'Vue')
  await chooseStyling(panels.panel, 'CSS')
  // A panel opened later, as the Code tab is on the next visit, writes the stylesheet it was left with.
  const next = await mount()
  drawRectangle(next.store, 100, 100, 200, 150)
  const reopened = await openCodePanel(next)
  await chooseSource(next, 'Vue')
  await until(() => docText(reopened).includes('<style scoped>'))
})
