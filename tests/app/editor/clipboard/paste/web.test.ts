import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { loadHTMLImporter } from '@/app/document/io/importer'
import { clearInMemoryClipboardHTML } from '@/app/editor/clipboard/memory'
import { offersLayers, pasteWebClipboard } from '@/app/editor/clipboard/paste/web'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { toast } from '@/app/shell/ui'

import { settle } from '#tests/helpers/async'
import {
  installTauriClipboard,
  mountClipboardEvents,
  pasteData,
  type TauriClipboard
} from '#tests/helpers/components/clipboard'
import { until } from '#tests/helpers/components/libraries'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'
import { clearToasts } from '#tests/helpers/toasts'

const WEB_HTML =
  '<h2 style="font-size: 32px; font-weight: 700">Design without lock-in</h2>' +
  '<p>Open files and <a href="https://openpencil.dev">an editor</a>.</p>' +
  '<div style="display: flex; gap: 8px"><span style="background-color: rgb(37, 99, 235); padding: 8px 12px">Get started</span></div>'
const WEB_TEXT = 'Design without lock-in\nOpen files and an editor.\nGet started'
const SOURCE =
  '<div style="display: flex; padding: 12px; background-color: rgb(238, 238, 255)"><button>Get started</button></div>'

beforeAll(async () => {
  await loadCanvasResources()
  installDom()
  // The importer loads on a first paste of web content; loaded, what waits on it takes no timer.
  await loadHTMLImporter()
})
afterAll(uninstallDom)

let clipboard: TauriClipboard
let panel: MountedComponent
let store: EditorStore
beforeEach(async () => {
  clipboard = installTauriClipboard()
  store = createEditorStore()
  await attachCanvas(store)
  panel = await mountClipboardEvents(store)
})
afterEach(() => {
  panel.unmount()
  store.dispose()
  clearInMemoryClipboardHTML()
  clearToasts()
  clipboard.uninstall()
})

interface Layer {
  type: string
  text: string
  links: string[]
}

const pageLayers = (): Layer[] =>
  store.graph.getChildren(store.state.currentPageId).map((node) => ({
    type: node.type,
    text: node.text,
    links: node.styleRuns.flatMap((run) => (run.style.hyperlink ? [run.style.hyperlink.value] : []))
  }))

const untilLayers = (count: number) =>
  until(panel, () => pageLayers().length === count, `${count} layers on the page`)

/** The notice offering to paste the HTML as layers, and what it says. */
const offers = () => toast.toasts.value.filter((entry) => entry.action?.label === 'Paste as layers')

function linkRuns() {
  return store.graph
    .getChildren(store.state.currentPageId)
    .flatMap((node) =>
      node.styleRuns.flatMap((run) =>
        run.style.hyperlink
          ? [{ start: run.start, length: run.length, url: run.style.hyperlink.value }]
          : []
      )
    )
}

test('a web page pastes as text with its links, and a notice offers it as layers', async () => {
  pasteData({ 'text/html': WEB_HTML, 'text/plain': WEB_TEXT })

  await untilLayers(1)
  expect(pageLayers()).toEqual([
    { type: 'TEXT', text: WEB_TEXT, links: ['https://openpencil.dev'] }
  ])
  await until(panel, () => offers().length > 0, 'the notice')
  expect(toast.toasts.value.map((entry) => [entry.message, entry.variant])).toEqual([
    ['Pasted as text.', 'default']
  ])
  expect(store.state.selectedIds.size).toBe(1)
})

test('a sentence copied from a page pastes as text without offering layers', async () => {
  // As Chromium copies a sentence from inside a paragraph: text styling only, no boxes.
  const textStyle = 'color: rgb(0, 0, 0); font-family: system-ui; font-size: 16px'
  const clipboardHTML =
    `<span style="${textStyle}; display: inline !important;">Open files and </span>` +
    `<a href="https://openpencil.dev/" style="${textStyle}">an editor</a>`
  const copy = { html: clipboardHTML, text: 'Open files and an editor' }

  expect(await pasteWebClipboard(store, copy)).toBe(true)
  // The notice is decided on after the importer answers; asking again waits as long.
  expect(await offersLayers(copy)).toBe(false)

  expect(pageLayers()).toEqual([
    { type: 'TEXT', text: 'Open files and an editor', links: ['https://openpencil.dev/'] }
  ])
  expect(offers()).toEqual([])
})

test('links land on the words the page linked, across line breaks', async () => {
  pasteData({
    'text/html':
      '<p>Home <a href="https://a.test/">Home</a> and <a href="https://b.test/">an editor</a></p>',
    'text/plain': 'Home Home and an\neditor'
  })

  await untilLayers(1)
  expect(linkRuns()).toEqual([
    { start: 5, length: 4, url: 'https://a.test/' },
    { start: 14, length: 9, url: 'https://b.test/' }
  ])
})

test('hidden text in the page does not move a link to another occurrence', async () => {
  pasteData({
    'text/html':
      '<p><span style="display: none">Home </span>Home <a href="https://a.test/">Home</a></p>',
    'text/plain': 'Home Home'
  })

  await untilLayers(1)
  expect(linkRuns()).toEqual([{ start: 5, length: 4, url: 'https://a.test/' }])
})

test('HTML without text or boxes pastes nothing, as in Figma', async () => {
  expect(await pasteWebClipboard(store, { html: '<p>Hello</p><p>world</p>', text: '' })).toBe(false)
  await settle()

  expect(pageLayers()).toEqual([])
  expect(toast.toasts.value).toEqual([])
})

test('plain text pastes as a text layer with nothing to offer', async () => {
  pasteData({ 'text/plain': 'Just a sentence' })

  await untilLayers(1)
  expect(pageLayers()).toEqual([{ type: 'TEXT', text: 'Just a sentence', links: [] }])
  await settle()
  expect(toast.toasts.value).toEqual([])
})

test('HTML source copied as plain text pastes as that text, with a notice offering layers', async () => {
  const hidden = '<div style="display: none"><b>Hidden</b></div>'
  pasteData({ 'text/plain': hidden })

  await untilLayers(1)
  expect(pageLayers()[0]?.text).toBe(hidden)
  await until(panel, () => offers().length > 0, 'the notice')
})

test('HTML source copied from an editor pastes as its code, not its highlighted rendering', async () => {
  // Editors put a highlighted rendering of the code beside it; the layers come from the code.
  pasteData({
    'text/plain': SOURCE,
    'text/html': `<pre><span style="color: red">${SOURCE}</span></pre>`
  })

  await untilLayers(1)
  expect(pageLayers()[0]?.text).toBe(SOURCE)
  await until(panel, () => offers().length > 0, 'the notice')
})
