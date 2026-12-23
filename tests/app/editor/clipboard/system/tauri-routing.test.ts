import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  spyOn,
  test,
  type Mock
} from 'bun:test'

import { gzipSync, strToU8 } from 'fflate'
import { toUint8Array } from 'js-base64'

import {
  frame,
  rectangle,
  symbolInstance,
  symbolMaster
} from '@open-pencil/test-support/sketch/archive'

import { clearInMemoryClipboardHTML } from '@/app/editor/clipboard/memory'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { toast } from '@/app/shell/ui'

import {
  clipboardData,
  dispatchClipboardEvent,
  installTauriClipboard,
  mountClipboardEvents,
  windowFile,
  type TauriClipboard
} from '#tests/helpers/components/clipboard'
import { mountCanvasMenu } from '#tests/helpers/components/context-menu'
import { until } from '#tests/helpers/components/libraries'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'
import { clearToasts } from '#tests/helpers/toasts'

const BLOCKED = 'Clipboard access is blocked in this browser context.'
const NOTHING_TO_PASTE = 'The clipboard holds nothing Open Canvas can paste.'

beforeAll(async () => {
  await loadCanvasResources()
  installDom()
})
afterAll(uninstallDom)

let clipboard: TauriClipboard
/** The app reports the failures it handles with a warning, which these tests expect. */
let warn: Mock<typeof console.warn>
const mounted: MountedComponent[] = []
const stores: EditorStore[] = []
const probes: HTMLElement[] = []
beforeEach(() => {
  clipboard = installTauriClipboard()
  warn = spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  for (const panel of mounted.splice(0)) panel.unmount()
  for (const store of stores.splice(0)) store.dispose()
  for (const probe of probes.splice(0)) probe.remove()
  window.getSelection()?.removeAllRanges()
  clearInMemoryClipboardHTML()
  clearToasts()
  clipboard.uninstall()
  warn.mockRestore()
})

/** The editor of a new document with the app's clipboard events bound over it. */
async function openEditor() {
  const store = createEditorStore()
  stores.push(store)
  await attachCanvas(store)
  const events = await mountClipboardEvents(store)
  mounted.push(events)
  const drawRect = () => {
    const id = store.createShape('RECTANGLE', 160, 160, 96, 72)
    store.select([id])
  }
  const pageChildren = () =>
    store.graph
      .getChildren(store.state.currentPageId)
      .map((node) => ({ name: node.name, type: node.type }))
  const untilChildren = (expected: { name: string; type: string }[]) =>
    until(
      events,
      () => JSON.stringify(pageChildren()) === JSON.stringify(expected),
      `the page to hold ${JSON.stringify(expected)}`
    )
  return { store, events, drawRect, pageChildren, untilChildren }
}

/** The editor with its right-click menu over a canvas. */
async function openEditorWithMenu() {
  const editor = await openEditor()
  const menu = await mountCanvasMenu(editor.store)
  mounted.push(menu.panel)
  return { ...editor, menu }
}

const toastMessages = () => toast.toasts.value.map((entry) => entry.message)

/** Adds `html` to the page and returns its element, which the test's end removes. */
function addProbe(html: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.append(host)
  probes.push(host)
  return host
}

function probeElement(host: HTMLElement, selector: string): Element {
  const found = host.querySelector(selector)
  if (!found) throw new Error(`Clipboard event target not found: ${selector}`)
  return found
}

test('Tauri copy writes selected design HTML without requiring ClipboardEvent.clipboardData', async () => {
  const { drawRect, events } = await openEditor()
  drawRect()

  dispatchClipboardEvent('copy')

  await until(events, () => clipboard.snapshot().text === 'Rectangle 1', 'the copy')
  const snapshot = clipboard.snapshot()
  expect(snapshot.html).toContain('(figma)')
  expect(snapshot.writes.some((entry) => entry.cmd === 'plugin:clipboard-manager|write_html')).toBe(
    true
  )
  expect(toastMessages()).not.toContain(BLOCKED)
})

test('Tauri paste restores copied design data from plugin clipboard text', async () => {
  const { drawRect, store, pageChildren, untilChildren, events } = await openEditor()
  drawRect()
  dispatchClipboardEvent('copy')
  await until(events, () => clipboard.snapshot().text === 'Rectangle 1', 'the copy')

  expect(pageChildren()).toHaveLength(1)
  store.deleteSelected()
  expect(pageChildren()).toHaveLength(0)

  dispatchClipboardEvent('paste')

  // A paste reads the plugin clipboard and loads the layer's fonts before it adds the layer.
  await untilChildren([{ name: 'Rectangle 1', type: 'RECTANGLE' }])
  await until(events, () => store.state.selectedIds.size === 1, 'the pasted layer selected')
  expect(toastMessages()).not.toContain(BLOCKED)
})

test('Tauri cut writes design data and deletes the selection', async () => {
  const { drawRect, untilChildren } = await openEditor()
  drawRect()

  dispatchClipboardEvent('cut')

  await untilChildren([])
  const snapshot = clipboard.snapshot()
  expect(snapshot.html).toContain('(figma)')
  expect(snapshot.text).toBe('Rectangle 1')
  expect(toastMessages()).not.toContain(BLOCKED)
})

test('Tauri cut keeps the selection when the clipboard write fails', async () => {
  const { drawRect, store, pageChildren, events } = await openEditor()
  drawRect()
  clipboard.rejectHTMLWrites()

  dispatchClipboardEvent('cut')
  await until(
    events,
    () => clipboard.snapshot().writes.some((entry) => entry.cmd.endsWith('write_html')),
    'the write'
  )
  await events.settle()

  expect(pageChildren()).toEqual([{ name: 'Rectangle 1', type: 'RECTANGLE' }])
  expect(store.state.selectedIds.size).toBe(1)
  const snapshot = clipboard.snapshot()
  expect(snapshot.html).toBe('')
  expect(snapshot.text).toBe('')
  expect(warn).toHaveBeenCalledWith('Tauri clipboard copy failed', expect.any(Error))
})

test('Tauri clipboard events from editable fields keep native text behavior', async () => {
  const { drawRect, store, pageChildren, events } = await openEditor()
  drawRect()
  const prepareCopy = spyOn(store, 'prepareCopy')
  const before = clipboard.snapshot()
  const host = addProbe(
    '<input data-clipboard-probe="input"><textarea data-clipboard-probe="textarea"></textarea><div contenteditable="true"><span>Text</span></div>'
  )

  dispatchClipboardEvent('copy', probeElement(host, '[data-clipboard-probe="input"]'))
  expect(clipboard.snapshot()).toEqual(before)
  dispatchClipboardEvent('copy', probeElement(host, '[data-clipboard-probe="textarea"]'))
  expect(clipboard.snapshot()).toEqual(before)
  dispatchClipboardEvent('cut', probeElement(host, '[contenteditable] span'))
  expect(clipboard.snapshot()).toEqual(before)
  dispatchClipboardEvent('paste', probeElement(host, '[contenteditable] span'))
  await events.settle()

  expect(prepareCopy).not.toHaveBeenCalled()
  expect(clipboard.snapshot()).toEqual(before)
  expect(pageChildren()).toHaveLength(1)
})

test('Tauri copy preserves selected document text instead of copying canvas layers', async () => {
  const { drawRect, store, events } = await openEditor()
  drawRect()
  const prepareCopy = spyOn(store, 'prepareCopy')
  const before = clipboard.snapshot()
  const host = addProbe('<div class="select-text">Assistant response</div>')
  const probe = probeElement(host, '.select-text')
  const range = document.createRange()
  range.selectNodeContents(probe)
  const selection = window.getSelection()
  if (!selection) throw new Error('No text selection')
  selection.removeAllRanges()
  selection.addRange(range)
  expect({ collapsed: selection.isCollapsed, text: selection.toString() }).toEqual({
    collapsed: false,
    text: 'Assistant response'
  })

  dispatchClipboardEvent('copy', probe)
  await events.settle()

  expect(prepareCopy).not.toHaveBeenCalled()
  expect(clipboard.snapshot()).toEqual(before)
  expect(store.state.selectedIds.size).toBe(1)
})

test('Tauri context-menu copy uses plugin clipboard fallback instead of blocked browser command', async () => {
  const { drawRect, menu, events } = await openEditorWithMenu()
  drawRect()

  await menu.rightClick(190, 190)
  await menu.choose('context-copy')

  await until(events, () => clipboard.snapshot().text === 'Rectangle 1', 'the copy')
  expect(toastMessages()).not.toContain(BLOCKED)
})

const ONE_PIXEL_PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
)

test('Tauri paste places images copied in a file manager', async () => {
  const { store, untilChildren } = await openEditor()
  clipboard.copyFiles({
    '/Users/designer/Pictures/photo.png': ONE_PIXEL_PNG,
    '/Users/designer/Pictures/mark.svg':
      '<svg width="20" height="20" viewBox="0 0 20 20"><rect width="20" height="20" fill="#f00"/></svg>'
  })

  dispatchClipboardEvent('paste')

  await untilChildren([
    { name: 'photo', type: 'RECTANGLE' },
    { name: 'mark', type: 'FRAME' }
  ])
  expect(store.state.selectedIds.size).toBe(2)
})

test('Tauri paste builds layers copied in Sketch, with the symbols they use', async () => {
  const { store, untilChildren } = await openEditor()
  // What Sketch puts under its own pasteboard type: the layers' JSON, gzip-compressed, with the
  // symbols they use apart from them.
  const badge = symbolMaster('badge', [rectangle({ name: 'Dot' })], { name: 'Badge' })
  clipboard.copySketch(
    gzipSync(
      strToU8(
        JSON.stringify({
          modelVersion: 182,
          absolutePosition: { _class: 'NSValue', type: 'point', value: '{300, 200}' },
          layers: [
            rectangle({ name: 'Card', frame: frame(0, 0, 120, 80) }),
            symbolInstance('badge', {}, { name: 'Badge', frame: frame(140, 0, 100, 100) })
          ],
          localSymbols: { badge }
        })
      )
    )
  )
  // ⌘V keeps where the layers were copied, wherever the pointer is.
  store.state.cursorCanvasX = 40
  store.state.cursorCanvasY = 40

  // Sketch puts a picture of the layers beside them, which is all the webview's event holds.
  dispatchClipboardEvent(
    'paste',
    window,
    clipboardData({}, [windowFile(ONE_PIXEL_PNG, 'image.png', 'image/png')])
  )

  // The symbol comes along as its component, as a paste from another document brings one.
  await untilChildren([
    { name: 'Badge', type: 'COMPONENT' },
    { name: 'Card', type: 'RECTANGLE' },
    { name: 'Badge', type: 'INSTANCE' }
  ])
  const card = store.graph.getChildren(store.state.currentPageId).find((n) => n.name === 'Card')
  expect({ x: card?.x, y: card?.y }).toEqual({ x: 300, y: 200 })
})

test('Tauri menu Paste pastes text from elsewhere as text', async () => {
  const { menu, untilChildren } = await openEditorWithMenu()
  clipboard.copyText('Copied from a text editor')

  await menu.rightClick(300, 300)
  await menu.choose('context-paste')

  await untilChildren([{ name: 'Copied from a text editor', type: 'TEXT' }])
})

test('Tauri menu Paste says when the clipboard holds nothing it can paste', async () => {
  const { menu, events, pageChildren } = await openEditorWithMenu()
  clipboard.copyFiles({})

  await menu.rightClick(300, 300)
  await menu.choose('context-paste')

  await until(events, () => toastMessages().includes(NOTHING_TO_PASTE), 'the notice')
  expect(toastMessages()).not.toContain(BLOCKED)
  expect(pageChildren()).toEqual([])
})

test('Tauri paste says the clipboard is blocked when copied images cannot be read', async () => {
  const { menu, events, pageChildren } = await openEditorWithMenu()
  clipboard.copyFiles({ '/Users/designer/Pictures/locked.png': null })

  await menu.rightClick(300, 300)
  await menu.choose('context-paste')

  await until(events, () => toastMessages().includes(BLOCKED), 'the notice')
  expect(warn).toHaveBeenCalledWith('Tauri clipboard file read failed', expect.any(Error))
  expect(pageChildren()).toEqual([])
})
