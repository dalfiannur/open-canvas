import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h } from 'vue'

import { colorToFill } from '@open-pencil/scene-graph/color'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'
import { CanvasRoot, CanvasSurface } from '@open-pencil/vue/canvas'

import { createEditorStore } from '@/app/editor/session/create'

import { modKey, stubPointerCapture } from '#tests/helpers/components/canvas-input'
import {
  canvasTextInput,
  pressInCanvasText,
  show,
  typeInCanvasText
} from '#tests/helpers/components/canvas-view'
import { settleFully } from '#tests/helpers/components/interact'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

/** What an SDK app writes: the canvas root around its surface, over the editor the app provides. */
const Sdk = defineComponent({
  props: {
    input: { type: Boolean, default: true },
    onFailed: { type: Function, default: undefined }
  },
  setup(props) {
    return () =>
      h(CanvasRoot, { showRulers: false, input: props.input, onFailed: props.onFailed }, () =>
        h(CanvasSurface)
      )
  }
})

/** The card's and the title's places on the canvas, as the story puts them. */
const CARD = { x: 220, y: 150, width: 160, height: 100 }
const TITLE = { x: 220, y: 60, width: 160, height: 24 }

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted?.store.dispose()
  mounted = undefined
})

/**
 * A card and a title on the page, a renderer to hit them, and `CanvasRoot` over them. The canvas
 * has no layout here, so a client point is a canvas point; its pointer is the browser's, without
 * the page around it.
 */
async function openCanvasRoot(
  props: { input?: boolean; onFailed?: (error: unknown) => void } = {}
) {
  const store = createEditorStore()
  await attachCanvas(store)
  const card = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    name: 'Card',
    ...CARD,
    fills: [colorToFill('#338cf2')]
  })
  const title = store.graph.createNode('TEXT', store.state.currentPageId, {
    name: 'Title',
    ...TITLE,
    text: 'Hello',
    fontSize: 18
  })
  show(store, { zoom: 1, panX: 0, panY: 0 })
  mounted = await mountInStore(Sdk, props, store)
  const canvas = expectDefined(mounted.root.querySelector('canvas'), 'canvas')
  stubPointerCapture(canvas)
  // The canvas input binds once the surface hands its element to the root.
  await settleFully(mounted)

  const at = { x: 0, y: 0 }
  const mouse = (type: string, detail: number, buttons: number) =>
    canvas.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: at.x,
        clientY: at.y,
        button: 0,
        buttons,
        detail
      })
    )
  const pointer = (type: string) =>
    canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: 'mouse',
        pointerId: 1,
        clientX: at.x,
        clientY: at.y,
        button: 0
      })
    )
  const move = (x: number, y: number) => {
    at.x = x
    at.y = y
    mouse('mousemove', 0, 0)
  }
  const press = (detail: number) => {
    pointer('pointerdown')
    mouse('mousedown', detail, 1)
  }
  const release = (detail: number) => {
    pointer('pointerup')
    mouse('mouseup', detail, 0)
  }
  return {
    store,
    canvas,
    cardId: card.id,
    titleId: title.id,
    selected: () => [...store.state.selectedIds],
    click(x: number, y: number) {
      move(x, y)
      press(1)
      release(1)
    },
    dblclick(x: number, y: number) {
      move(x, y)
      press(1)
      release(1)
      press(2)
      release(2)
      mouse('dblclick', 2, 0)
    },
    drag(from: Vector, to: Vector, steps = 8) {
      move(from.x, from.y)
      press(1)
      for (let step = 1; step <= steps; step++) {
        move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps)
      }
      release(1)
    }
  }
}

const cardCentre = { x: CARD.x + CARD.width / 2, y: CARD.y + CARD.height / 2 }
const titleCentre = { x: TITLE.x + 20, y: TITLE.y + TITLE.height / 2 }

test('CanvasRoot takes pointer input: a click selects the card and a drag moves it', async () => {
  const root = await openCanvasRoot()
  root.click(cardCentre.x, cardCentre.y)
  expect(root.selected()).toEqual([root.cardId])

  root.drag(cardCentre, { x: cardCentre.x + 40, y: cardCentre.y + 20 })
  const card = expectDefined(root.store.graph.getNode(root.cardId), 'card')
  expect([card.x, card.y]).toEqual([CARD.x + 40, CARD.y + 20])
})

test('CanvasRoot takes typing: a double-click edits the title and keys change it', async () => {
  const root = await openCanvasRoot()

  root.dblclick(titleCentre.x, titleCentre.y)
  expect(root.store.state.editingTextId).toBe(root.titleId)
  // The textarea's listeners bind on the tick after the text opens.
  await mounted?.settle()
  // Select all, as Ctrl+A or Cmd+A does, then type over it.
  canvasTextInput().dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'a',
      code: 'KeyA',
      [modKey() === 'Meta' ? 'metaKey' : 'ctrlKey']: true,
      bubbles: true,
      cancelable: true
    })
  )
  typeInCanvasText('Bye')
  pressInCanvasText('Escape')
  await until(
    expectDefined(mounted, 'mounted'),
    () => root.store.graph.getNode(root.titleId)?.text === 'Bye',
    'the typed title'
  )
  expect(root.store.state.editingTextId).toBeNull()
})

test('CanvasRoot with input off only draws', async () => {
  const root = await openCanvasRoot({ input: false })

  root.click(cardCentre.x, cardCentre.y)
  expect(root.selected()).toEqual([])

  root.drag(cardCentre, { x: cardCentre.x + 40, y: cardCentre.y + 20 })
  const card = expectDefined(root.store.graph.getNode(root.cardId), 'card')
  expect([card.x, card.y]).toEqual([CARD.x, CARD.y])

  root.dblclick(titleCentre.x, titleCentre.y)
  expect(root.store.state.editingTextId).toBeNull()
})

test('CanvasRoot reports a surface that cannot start instead of reporting ready', async () => {
  const failures: unknown[] = []
  const root = await openCanvasRoot({ onFailed: (error) => failures.push(error) })
  await until(
    expectDefined(mounted, 'mounted'),
    () => failures.length > 0,
    'the failure to be reported'
  )
  // happy-dom has no WebGL, so no surface can be made; a surface that starts reports ready.
  expect(failures).toHaveLength(1)
  expect(root.canvas.isConnected).toBe(true)
})
