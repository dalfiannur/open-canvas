import { afterAll, afterEach, beforeAll, mock } from 'bun:test'

import * as vueuseModule from '@vueuse/core'
import { onMounted, shallowRef } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import VariablesDialog from '@/components/variables/VariablesDialog.vue'

import { fillInput } from '#tests/helpers/components/authoring'
import { modKey } from '#tests/helpers/components/canvas-input'
import { editorViewNamed } from '#tests/helpers/components/code/editor'
import { pressKey, settleFully, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'

/**
 * Waits out the inspector's swap: Vue's out-in transition hands over on animation frames, which
 * `settleFully` is too short for.
 */
export async function settleSwap(panel: Pick<MountedComponent, 'settle'>): Promise<void> {
  await settleFully(panel)
  await wait(150)
  await panel.settle()
}

/** The element marked `data-test-id` in the page, dialogs and popups included. */
export function byId(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-test-id=${JSON.stringify(id)}]`)
}

/** The element marked `data-test-id`; fails the test where the page has none. */
export function need(id: string): HTMLElement {
  return expectDefined(byId(id), `element with data-test-id "${id}"`)
}

/** Every element marked `data-test-id`. */
export function allById(id: string, root: ParentNode = document): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`[data-test-id=${JSON.stringify(id)}]`)]
}

/** An input or text area in `root` by its accessible name: its label, or the one that points at it. */
export function fieldNamed(root: ParentNode, name: string): HTMLInputElement {
  const labelled = [...root.querySelectorAll<HTMLLabelElement>('label')].find(
    (label) => label.textContent?.trim() === name
  )
  const target = labelled?.htmlFor ? document.getElementById(labelled.htmlFor) : null
  const found =
    target instanceof HTMLInputElement
      ? target
      : [...root.querySelectorAll<HTMLInputElement>('input,textarea')].find(
          (element) => element.getAttribute('aria-label') === name
        )
  return expectDefined(found, `field "${name}"`)
}

/** The width the tokens panel is given: wide enough for the collections sidebar beside the list. */
const PANEL_WIDTH = 1000

/** VueUse's own, as it loaded: before any test window existed. */
const vueuse = { ...vueuseModule }

/**
 * `useElementSize` as a browser's resize observer would report it, which VueUse leaves out where
 * it bound no window. The tokens panel is given a width here, and every other element reads zero,
 * as it does without layout.
 */
function useElementSize(target: Parameters<typeof vueuse.useElementSize>[0]) {
  const width = shallowRef(0)
  const height = shallowRef(0)
  onMounted(() => {
    const element = vueuse.unrefElement(target)
    if (element?.getAttribute('data-test-id') === 'tokens-panel') width.value = PANEL_WIDTH
  })
  return { width, height, stop: () => undefined }
}

/**
 * Gives the tokens panel a width, which it lays itself out by and happy-dom reads as zero: wide
 * here, so collections and groups sit in the sidebar. Call it after `installDom`; the returned
 * function puts VueUse back, for `afterAll`.
 */
export function sizeTokensPanel(): () => void {
  // oxlint-disable-next-line @open-pencil/runtime/no-module-mocking -- Reports the tokens panel's width where VueUse has no window to observe it in; the returned function puts VueUse back.
  void mock.module('@vueuse/core', () => ({ ...vueuse, useElementSize }))
  return () => {
    // oxlint-disable-next-line @open-pencil/runtime/no-module-mocking -- Undoes `sizeTokensPanel`.
    void mock.module('@vueuse/core', () => vueuse)
  }
}

/** The variables dialog over a document, open, as View ▸ Variables… leaves it. */
export async function mountVariablesDialog(
  store: EditorStore = createEditorStore()
): Promise<MountedComponent> {
  const panel = await mountInStore(VariablesDialog, {}, store)
  store.state.variablesOpen = true
  await settleFully(panel)
  return panel
}

/** The variable rows of the open collection. */
export function variableRows(): HTMLElement[] {
  return allById('variable-row')
}

/** The row whose text holds `text`. */
export function variableRow(text: string): HTMLElement {
  const found = variableRows().find((row) => row.textContent?.includes(text))
  return expectDefined(found, `variable row "${text}"`)
}

/** The row names, as the list shows them. */
export function rowTexts(): string[] {
  return variableRows().map((row) => row.textContent?.trim() ?? '')
}

/** Selects a row as the mouse does; `init` holds modifier keys. */
export async function clickRow(
  panel: MountedComponent,
  row: HTMLElement,
  init: MouseEventInit = {}
): Promise<void> {
  const press = {
    bubbles: true,
    cancelable: true,
    button: 0,
    pointerId: 1,
    isPrimary: true,
    ...init
  }
  row.dispatchEvent(new PointerEvent('pointerdown', press))
  row.dispatchEvent(new PointerEvent('pointerup', press))
  row.dispatchEvent(new MouseEvent('click', press))
  await settleSwap(panel)
}

/** The inspector's Name field of the selected variable. */
export function inspectorName(): HTMLInputElement {
  return fieldNamed(need('token-inspector'), 'Name')
}

/**
 * Types `text` into a field and presses Enter: a browser fires the field's `change` before the
 * key reaches the page's handlers, which the app's fields commit on.
 */
export async function typeAndCommit(
  panel: MountedComponent,
  input: HTMLInputElement,
  text: string
): Promise<void> {
  await fillInput(panel, input, text)
  input.dispatchEvent(new Event('change', { bubbles: true }))
  pressKey(input, 'Enter')
  await settleSwap(panel)
}

/** A document holding one collection with a red `primary-color` variable. */
export function storeWithColor() {
  const store = createEditorStore()
  const collection = store.graph.createCollection('Test Collection')
  store.graph.createVariable('primary-color', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
  return { store, collection }
}

/**
 * The window and panel width a file of variables-dialog tests runs in, and a function that opens
 * the dialog over a document (a fresh one holding a red variable by default) and unmounts it after
 * the test.
 */
export function useVariablesDialog(): (store?: EditorStore) => Promise<MountedComponent> {
  let unsize: (() => void) | undefined
  let mounted: MountedComponent | undefined
  beforeAll(() => {
    installDom()
    unsize = sizeTokensPanel()
  })
  afterAll(async () => {
    unsize?.()
    await uninstallDom()
  })
  afterEach(() => {
    mounted?.unmount()
    mounted = undefined
  })
  return async (store = storeWithColor().store) => {
    mounted = await mountVariablesDialog(store)
    return mounted
  }
}

/**
 * A Theme collection of two modes with one hidden variable, a second collection copy of it, and a
 * Size collection: what a file holds after adding a library's collection twice.
 */
export function seedLibraryCopies(store: EditorStore): void {
  const { graph } = store
  const theme = graph.createCollection('Theme')
  graph.renameMode(theme.id, theme.defaultModeId, 'Light')
  graph.createMode(theme.id, 'Dark')
  const radius = graph.createVariable('radius', 'FLOAT', theme.id, 4)
  Object.assign(theme, { key: 'theme-a', version: '1:1' })
  Object.assign(radius, { key: 'radius-a', version: '1:1', hiddenFromPublishing: true })
  graph.addCollection({
    ...structuredClone(theme),
    id: `${theme.id}-copy`,
    key: 'theme-b',
    variableIds: []
  })
  const size = graph.createCollection('Size')
  graph.createVariable('gap', 'FLOAT', size.id, 8)
  graph.createVariable('icon', 'FLOAT', size.id, 16)
}

/** A Motion collection holding one timing and one easing. */
export function seedMotionVariables(store: EditorStore): void {
  const collection = store.graph.createCollection('Motion')
  store.graph.createVariable('fast', 'TIMING', collection.id, 0.15)
  store.graph.createVariable('standard', 'EASING', collection.id, { easing: 'INOUT_CUBIC' })
}

/** A variable's stored value in its collection's first mode, found by name. */
export function storedVariableValue(store: EditorStore, name: string) {
  const variable = [...store.graph.variables.values()].find((candidate) => candidate.name === name)
  return variable && Object.values(variable.valuesByMode)[0]
}

/** Presses the platform's undo chord (redo with `redo`) on `target`; true when the dialog took it. */
export function modUndo(target: Element, redo = false): boolean {
  const mod = modKey() === 'Meta' ? { metaKey: true } : { ctrlKey: true }
  return pressKey(target, 'KeyZ', { ...mod, shiftKey: redo, key: 'z' }).defaultPrevented
}

/** The formula field named `label` in the open inspector: its CodeMirror view and content element. */
export function formulaField(label: string) {
  const { view, content } = editorViewNamed(label)
  return {
    view,
    content,
    /** What the value gives after its text, such as `= 12px`. */
    result: () => view.dom.querySelector('.cm-formula-result')?.textContent ?? '',
    /** What the field reads as plain source, pills included. */
    text: () => view.state.doc.toString(),
    /** Replaces the whole value as `fill` does, leaving the caret at its end and no completion open. */
    fill(text: string) {
      view.focus()
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        selection: { anchor: text.length }
      })
    },
    /** Presses Enter or Escape in the field. */
    press: (code: 'Enter' | 'Escape', init: KeyboardEventInit = {}) =>
      pressKey(content, code, { ...init, key: code }),
    /** The references a value holds, shown as pills. */
    pills: () => [...content.querySelectorAll<HTMLElement>('[data-reference]')]
  }
}
