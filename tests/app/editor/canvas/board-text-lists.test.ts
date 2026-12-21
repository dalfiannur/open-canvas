import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { defineComponent, h, ref } from 'vue'

import { useTextEdit } from '@open-pencil/vue/canvas/text-edit'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { pressInCanvasText, show, typeInCanvasText } from '#tests/helpers/components/canvas-view'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: CanvasInput
let typing: MountedComponent

afterEach(() => {
  typing.unmount()
  canvas.unmount()
})

/** A board, as New board starts one, with the page shown at 100% and its origin 100 px in. */
async function setup(): Promise<EditorStore> {
  const store = createEditorStore()
  await attachCanvas(store)
  store.setDocumentKind('board')
  store.state.pageColor = { r: 245 / 255, g: 245 / 255, b: 245 / 255, a: 1 }
  canvas = await mountCanvasInput(store)
  const canvasRef = ref<HTMLCanvasElement | null>(canvas.canvas)
  typing = await mountInStore(
    defineComponent({
      setup() {
        useTextEdit(canvasRef, store)
        return () => h('div')
      }
    }),
    {},
    store
  )
  show(store, { zoom: 1, panX: 100, panY: 100 })
  return store
}

/** The words of the text being typed into, and each paragraph's list style. */
function editedText(store: EditorStore) {
  const id = store.state.editingTextId
  const node = id ? store.graph.getNode(id) : undefined
  if (!node) throw new Error('No text is being edited')
  return { text: node.text, paragraphs: node.textParagraphs }
}

/** Types `typed` as a board text's whole words, from its start. */
async function typeIntoText(store: EditorStore, typed: string) {
  const id = store.createShape('TEXT', 40, 40, 240, 40)
  store.graph.updateNode(id, { text: 'Board text' })
  store.select([id])
  // Enter opens the text on the next frame, all of it selected.
  canvas.press('Enter')
  await until(typing, () => store.state.editingTextId === id, 'the text to open')
  typeInCanvasText(typed)
}

describe('list shorthand on a board', () => {
  test('`[ ] ` starts a checklist on a board, and Enter goes on with another item', async () => {
    const store = await setup()

    await typeIntoText(store, '[ ] Buy milk')
    pressInCanvasText('Enter')
    typeInCanvasText('Eggs')
    expect(editedText(store)).toEqual({
      text: 'Buy milk\nEggs',
      paragraphs: [
        { listType: 'CHECKLIST', indentation: 1 },
        { listType: 'CHECKLIST', indentation: 1 }
      ]
    })
  })

  test('`[x] ` starts a ticked item, and `- ` and `1. ` start bulleted and numbered lists', async () => {
    const store = await setup()

    await typeIntoText(store, '[x] Done')
    expect(editedText(store)).toEqual({
      text: 'Done',
      paragraphs: [{ listType: 'CHECKLIST', indentation: 1, checked: true }]
    })
    pressInCanvasText('Escape')
    canvas.press('Escape')

    await typeIntoText(store, '- one')
    expect(editedText(store).paragraphs).toEqual([{ listType: 'UNORDERED', indentation: 1 }])
    pressInCanvasText('Escape')
    canvas.press('Escape')

    await typeIntoText(store, '1. first')
    expect(editedText(store).paragraphs).toEqual([{ listType: 'ORDERED', indentation: 1 }])
  })
})

test('a click ticks a box hung outside its text', async () => {
  const store = await setup()
  const text = store.graph.createNode('TEXT', store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 200,
    height: 48,
    fontSize: 16,
    text: 'Pay\nShip',
    hangingList: true,
    textParagraphs: [
      { listType: 'CHECKLIST', indentation: 1 },
      { listType: 'CHECKLIST', indentation: 1 }
    ]
  })
  const ticks = () => store.graph.getNode(text.id)?.textParagraphs.map((p) => p.checked === true)

  // The first box hangs left of the text, half an indent before its words, on its first line.
  canvas.click(100 - 12 + 100, 100 + 10 + 100)
  expect(ticks()).toEqual([true, false])
})
