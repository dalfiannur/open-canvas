import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'bun:test'

import { defineComponent, h } from 'vue'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import * as placeModule from '@/app/document/io/place'
import { createEditorStore } from '@/app/editor/session/create'
import { pendingTokenImport } from '@/app/editor/tokens/dialog'
import { useDocumentDrop } from '@/app/shell/document-drop'
import { toast } from '@/app/shell/ui'
import { activeTab, getTabsSnapshot } from '@/app/tabs'

import { settle } from '#tests/helpers/automation/handlers'
import { removeAllTabs, until } from '#tests/helpers/components/app-shell'
import { wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { openDocumentTab } from '#tests/helpers/components/view-menu'

beforeAll(installDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

const DropTarget = defineComponent({
  setup() {
    useDocumentDrop()
    return () => h('canvas', { 'data-test-id': 'canvas-element' })
  }
})

let mounted: MountedComponent | undefined
let store: ReturnType<typeof createEditorStore>
beforeEach(async () => {
  store = createEditorStore()
  openDocumentTab(store)
  mounted = await mountInStore(DropTarget, {}, store)
})
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  for (const entry of toast.toasts.value) toast.remove(entry.id)
  pendingTokenImport(store).value = null
  store.state.variablesOpen = false
  removeAllTabs()
  vi.restoreAllMocks()
})

/** Drops files on the canvas the way a drag from the desktop delivers them. */
function dropOnCanvas(files: File[]) {
  const canvas = expectDefined(mounted?.root.querySelector('canvas'))
  const transfer = {
    types: ['Files'],
    files,
    dropEffect: 'none',
    items: files.map((file) => ({ kind: 'file', getAsFile: () => file }))
  }
  for (const type of ['dragover', 'drop']) {
    const event = new DragEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: 200,
      clientY: 200
    })
    Object.defineProperty(event, 'dataTransfer', { value: transfer })
    canvas.dispatchEvent(event)
  }
}

const textFile = (name: string, text: string) => new File([text], name)
const documentTabs = () => getTabsSnapshot().filter((tab) => tab.kind === 'document')
const toasts = () => toast.toasts.value.map((entry) => entry.message)

test('a document dropped on the canvas opens in a new tab', async () => {
  await initCodec()
  const source = new SceneGraph()
  source.createNode('ELLIPSE', expectDefined(source.getPages()[0]).id, { width: 40, height: 40 })
  const bytes = await exportFigFile(source)
  // An untouched empty tab would take the document in, so the open needs a tab of its own.
  store.createShape('RECTANGLE', 0, 0, 10, 10)
  const before = documentTabs().length

  dropOnCanvas([new File([bytes.slice()], 'circle-text.fig')])
  await settle(
    until(
      () =>
        documentTabs().length === before + 1 && activeTab.value?.store.state.preparation === null
    ),
    (tab) =>
      // No canvas draws the opened page here, so its frame is shown for it.
      tab.preparationController.acknowledgePresentation({
        renderVersion: Number.MAX_SAFE_INTEGER,
        sceneVersion: Number.MAX_SAFE_INTEGER
      })
  )

  expect(activeTab.value?.store.state.documentName).toBe('circle-text')
  expect(documentTabs().at(-1)).toBe(activeTab.value)
})

test('a dropped file that is neither a document nor an image reports that it cannot open', async () => {
  const before = getTabsSnapshot().length

  dropOnCanvas([textFile('notes.txt', 'hello')])
  await until(() => toasts().length > 0)

  expect(toasts().some((message) => message.includes('Could not open “notes.txt”'))).toBe(true)
  expect(getTabsSnapshot()).toHaveLength(before)
})

test('a design token file dropped on the canvas opens the variables import', async () => {
  const tokens = { color: { $type: 'color', brand: { $value: '#2563eb' } } }
  const before = getTabsSnapshot().length
  const file = textFile('brand.tokens.json', JSON.stringify(tokens))

  dropOnCanvas([file])
  await wait(20)

  expect(store.state.variablesOpen).toBe(true)
  expect(pendingTokenImport(store).value?.map(({ name }) => name)).toEqual(['brand.tokens.json'])
  expect(toasts().some((message) => message.includes('Could not open'))).toBe(false)
  expect(getTabsSnapshot()).toHaveLength(before)
})

test('an SVG dropped on the canvas is left for the canvas to place, not opened as a document', async () => {
  const before = getTabsSnapshot().length
  const place = vi.spyOn(placeModule, 'placeFiles').mockResolvedValue()
  const svg = '<svg width="20" height="20"><rect width="20" height="20" fill="#f00"/></svg>'

  dropOnCanvas([textFile('mark.svg', svg)])
  await wait(20)

  expect(place).not.toHaveBeenCalled()
  expect(toasts().some((message) => message.includes('Could not open'))).toBe(false)
  expect(getTabsSnapshot()).toHaveLength(before)
})

test('an HTML page dropped on the canvas is placed as layers, not opened as a document', async () => {
  const before = getTabsSnapshot().length
  const place = vi.spyOn(placeModule, 'placeFiles').mockResolvedValue()
  const card = textFile('card.html', '<div><p>Placed card</p></div>')

  dropOnCanvas([card])
  await until(() => place.mock.calls.length > 0)

  expect(place.mock.calls[0]?.[0]).toBe(store)
  expect(place.mock.calls[0]?.[1]).toEqual([card])
  expect(getTabsSnapshot()).toHaveLength(before)
})
