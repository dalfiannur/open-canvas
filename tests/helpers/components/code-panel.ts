import { afterEach } from 'bun:test'

import { EditorView as View } from '@codemirror/view'
import type { EditorView } from '@codemirror/view'
import type { Component } from 'vue'

import { fontManager } from '@open-pencil/core/text'
import type { SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { codeStyling } from '@/app/code/styling'
import type { EditorStore } from '@/app/editor/session'

import { until } from '#tests/helpers/components/app-shell'
import {
  stubSandboxFrame,
  stubScriptImports,
  type SandboxFrames
} from '#tests/helpers/components/code-sandbox'
import { settleFully } from '#tests/helpers/components/interact'
import { installDom, mountInStore, type MountedComponent } from '#tests/helpers/components/mount'
import { button, popupEntry } from '#tests/helpers/components/query'
import { maybeTestId, testId } from '#tests/helpers/components/settings-dialog'
import { loadCanvasResources } from '#tests/helpers/libraries/pixels'

export interface MountedCodePanel extends MountedComponent {
  frames: SandboxFrames
}

/**
 * Mounts the Code panel as the Properties panel holds it. The panel's sandbox frame is a bundled
 * script Bun cannot load, so the panel is imported after it is stubbed, and `stubSandboxFrame`
 * has the frame run in the page (see `code-sandbox.ts`).
 */
export async function mountCodePanel(
  props: Record<string, unknown> = {},
  store?: EditorStore
): Promise<MountedCodePanel> {
  stubScriptImports()
  const { default: CodePanel }: { default: Component } = await import('@/components/CodePanel.vue')
  const frames = stubSandboxFrame()
  const panel = await mountInStore(CodePanel, props, store)
  return {
    ...panel,
    frames,
    unmount() {
      panel.unmount()
      frames.restore()
    }
  }
}

/** The CodeMirror view of the editor the panel shows, once it has loaded. */
export async function codeView(panel: MountedComponent): Promise<EditorView> {
  await until(() => document.querySelector('[data-slot="code-editor"] .cm-content') !== null)
  const content = expectDefined(
    document.querySelector<HTMLElement>('[data-slot="code-editor"] .cm-content'),
    'code editor content'
  )
  await panel.settle()
  return expectDefined(View.findFromDOM(content), 'code editor view')
}

/** The editor's content element: where its lines, tags and diagnostics are drawn. */
export function codeContent(): HTMLElement {
  return expectDefined(
    document.querySelector<HTMLElement>('[data-slot="code-editor"] .cm-content'),
    'code editor content'
  )
}

/** The panel's editor, or null while the panel shows its empty state. */
export function maybeCodeContent(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="code-editor"] .cm-content')
}

/** Replaces all the code with `text`, as selecting all and pasting or filling the field does. */
export function replaceCode(view: EditorView, text: string): void {
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
    selection: { anchor: text.length },
    userEvent: 'input.paste'
  })
}

/** What the panel shows: its status line, error and source. */
export function panelStatus(): string {
  return testId('code-panel-status').textContent.trim()
}

export function panelError(): HTMLElement | null {
  return maybeTestId('code-panel-error')
}

/** Chooses `label` in the source list, as a person opens it and picks. */
export async function chooseSource(panel: MountedComponent, label: string): Promise<void> {
  testId('code-panel-source').dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })
  )
  await settleFully(panel)
  popupEntry('option', label).click()
  await settleFully(panel)
}

/** Chooses a styling in the control beside the source list. */
export async function chooseStyling(panel: MountedComponent, label: string): Promise<void> {
  const button = [...testId('code-panel-styling').querySelectorAll<HTMLElement>('button')].find(
    (item) => (item.getAttribute('aria-label') ?? item.textContent.trim()) === label
  )
  expectDefined(button, `styling ${label}`).click()
  await settleFully(panel)
}

/** A rectangle on the current page, selected as drawing one with the tool leaves it; its ID. */
export function drawRectangle(store: EditorStore, x: number, y: number, w: number, h: number) {
  const { id } = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    name: 'Rectangle',
    x,
    y,
    width: w,
    height: h
  })
  store.select([id])
  return id
}

/** The first layer of the document named `name`. */
export function layerNamed(store: EditorStore, name: string): SceneNode | undefined {
  return [...store.graph.getAllNodes()].find((node) => node.name === name)
}

/** Opens the editor; with nothing selected that means choosing to write new Design JSX. */
export async function openCodePanel(panel: MountedComponent): Promise<EditorView> {
  if (!maybeCodeContent()) {
    button(panel.root, 'Write JSX').click()
    await panel.settle()
  }
  return codeView(panel)
}

/** The named layers' places and main components, and the layers connectors join. */
export interface CodePreviewLinks {
  layers: Record<
    string,
    { id: string; x: number; y: number; width: number; componentId: string | null }
  >
  /** The layer ids each connector's ends follow. */
  connectorEnds: [string | null, string | null][]
}

export function previewLinks(store: EditorStore, names: string[]): CodePreviewLinks {
  const nodes = [...store.graph.getAllNodes()]
  const layers: CodePreviewLinks['layers'] = {}
  for (const name of names) {
    const node = nodes.find((candidate) => candidate.name === name)
    if (!node) continue
    const { id, x, y, width, componentId } = node
    layers[name] = { id, x, y, width, componentId }
  }
  return {
    layers,
    connectorEnds: nodes
      .filter((node) => node.type === 'CONNECTOR')
      .map((node): [string | null, string | null] => [
        node.connectorStart?.nodeId ?? null,
        node.connectorEnd?.nodeId ?? null
      ])
  }
}

/** The text each warning underline of the editor covers, in order. */
export function warningTexts(): string[] {
  return [...document.querySelectorAll('[data-slot="code-editor"] .cm-lintRange-warning')].map(
    (range) => range.textContent
  )
}

/** The text each info underline of the editor covers: code the canvas has changed since. */
export function infoTexts(): string[] {
  return [...document.querySelectorAll('[data-slot="code-editor"] .cm-lintRange-info')].map(
    (range) => range.textContent
  )
}

/** The tag names the editor marks for the element around the cursor. */
export function activeTags(): string[] {
  return [...document.querySelectorAll('[data-slot="code-editor"] .cm-layer-tag')].map(
    (tag) => tag.textContent
  )
}

/** The line of the editor's code that holds `text`. */
export function lineWith(
  view: EditorView,
  text: string
): { from: number; to: number; text: string } {
  for (let number = 1; number <= view.state.doc.lines; number++) {
    const line = view.state.doc.line(number)
    if (line.text.includes(text)) return line
  }
  throw new Error(`No line with ${text}`)
}

/**
 * Puts the caret in the line that holds `text`, `column` characters in, as a click there does:
 * the editor takes focus and the caret is where the person pointed.
 */
export function caretIn(view: EditorView, text: string, column = 3): void {
  const line = lineWith(view, text)
  view.focus()
  view.dispatch({ selection: { anchor: line.from + column } })
}

/** Puts the caret on `target` within the line that holds `text`, as clicking that word does. */
export function caretOn(view: EditorView, text: string, target: string): void {
  const line = lineWith(view, text)
  view.focus()
  view.dispatch({ selection: { anchor: line.from + line.text.indexOf(target) + 1 } })
}

/** Types `replacement` over the word `token` of the line that holds `text`, as a double click and typing do. */
export function replaceWord(
  view: EditorView,
  text: string,
  token: string,
  replacement: string
): void {
  const line = lineWith(view, text)
  const found = new RegExp(`(?<![\\w.])${token.replaceAll(/\W/g, '\\$&')}(?![\\w.])`).exec(
    line.text
  )
  if (!found) throw new Error(`No ${token} in the line with ${text}`)
  const from = line.from + found.index
  view.focus()
  view.dispatch({
    changes: { from, to: from + token.length, insert: replacement },
    selection: { anchor: from + replacement.length },
    userEvent: 'input.type'
  })
}

/**
 * Runs `edit`, which changes the code, and waits until the live preview of the code it left has
 * been applied: the status line reads as updated only once a preview has run.
 */
export async function afterPreview(panel: MountedCodePanel, edit: () => void): Promise<void> {
  const before = panel.frames.requests.length
  edit()
  await until(() => panel.frames.requests.length > before)
  await until(() => {
    const tone = testId('code-panel-status').getAttribute('data-tone')
    if (tone === 'error') throw new Error(`Preview failed: ${panelError()?.textContent}`)
    return tone === 'success'
  })
}

/**
 * Installs the test window for a Code panel that renders previews. A preview lays its text out,
 * and the faces it needs load by a browser's paths once there is a window, which no test can
 * serve, so they load first, with CanvasKit.
 */
export async function installCodeDom(): Promise<void> {
  await loadCanvasResources()
  for (const style of ['Regular', 'Medium', 'Bold']) await fontManager.loadFont('Inter', style)
  installDom()
}

/**
 * The Code panel a test file mounts: one at a time, unmounted after each test with the styling
 * the panel remembers put back to its default, which the next test reads.
 */
export function useCodePanels() {
  let mounted: MountedCodePanel | undefined
  afterEach(() => {
    mounted?.unmount()
    mounted = undefined
    codeStyling.value = 'tailwind'
  })
  return {
    async mount(
      props: Record<string, unknown> = {},
      store?: EditorStore
    ): Promise<MountedCodePanel> {
      mounted?.unmount()
      mounted = await mountCodePanel(props, store)
      return mounted
    },
    /** The panel the test has mounted. */
    get panel(): MountedCodePanel {
      return expectDefined(mounted, 'a mounted Code panel')
    }
  }
}
