import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { RULER_SIZE } from '@open-pencil/core/constants'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import { useComments } from '@/app/comments/use'
import { appPreferences } from '@/app/settings/preferences/store'

import { removeAllTabs, until } from '#tests/helpers/components/app-shell'
import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import {
  clusters,
  commentTool,
  composerNamed,
  dragOnCanvas,
  dragPin,
  items,
  onScreen,
  openCommentsWorkspace,
  pins,
  placeComment,
  pressed,
  thread,
  toolButton,
  type CommentsWorkspace
} from '#tests/helpers/components/comments'
import { pressKey, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { uninstallDom } from '#tests/helpers/components/mount'
import { closeMenus } from '#tests/helpers/components/view-menu'

beforeAll(installCanvasDom)
afterAll(uninstallDom)

let workspace: CommentsWorkspace | undefined
afterEach(() => {
  workspace?.close()
  workspace = undefined
  removeAllTabs()
  appPreferences.value.comments.showOnCanvas = true
})

/** The Comment tool on a new document, with the comment at each point placed and its thread closed. */
async function withComments(...points: Vector[]) {
  workspace = await openCommentsWorkspace()
  const ws = workspace
  commentTool().click()
  await ws.settle()
  for (const [index, point] of points.entries()) {
    await placeComment(ws, point.x, point.y, `note ${index + 1}`)
    pressKey(expectDefined(composerNamed('Reply'), 'reply'), 'Escape')
    await ws.settle()
  }
  return ws
}

const numeric = (css: string) => Number.parseFloat(css)

/** Where a pin's tip is in its layer, as its style says. */
function tip(pin: HTMLElement) {
  return { x: numeric(pin.style.left), y: numeric(pin.style.top) }
}

test('a pin can be dragged, and the toolbar still picks tools in the Comment tool', async () => {
  const ws = await withComments({ x: 150, y: 150 })
  const comments = useComments()
  const pin = expectDefined(pins()[0], 'pin')
  const before = {
    place: comments.pinPosition(expectDefined(comments.threads.value[0], 'thread')),
    tip: tip(pin)
  }

  dragPin(pin, { x: 108, y: 142 }, { x: 148, y: 182 })
  await ws.settle()
  const moved = comments.pinPosition(expectDefined(comments.threads.value[0], 'thread'))
  const zoom = ws.store.state.zoom
  expect(Math.round(moved.x - before.place.x)).toBe(Math.round(40 / zoom))
  expect(Math.round(moved.y - before.place.y)).toBe(Math.round(40 / zoom))
  expect(Math.round(tip(pin).x - before.tip.x)).toBe(40)
  expect(Math.round(tip(pin).y - before.tip.y)).toBe(40)
  // A drag only moves the pin: the click that ends it does not open its thread.
  expect(thread()).toBeNull()

  // Scrolling over a pin pans the canvas under it.
  const panned = ws.store.state.panY
  pin.dispatchEvent(
    new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaY: 100,
      clientX: 120,
      clientY: 160
    })
  )
  await ws.settle()
  expect(panned - ws.store.state.panY).toBeGreaterThan(20)

  toolButton('RECTANGLE').click()
  await ws.settle()
  expect(pressed(commentTool())).toBe('false')
})

test('right-clicking a pin opens comment actions, not the layer menu', async () => {
  const ws = await withComments({ x: 150, y: 150 })
  expectDefined(pins()[0], 'pin').dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: 150,
      clientY: 150
    })
  )
  await settleFully(ws.canvas)
  const menu = expectDefined(document.querySelector<HTMLElement>('[role=menu]'), 'menu')
  const inMenu = (selector: string) => menu.querySelectorAll(selector).length
  expect(inMenu('[data-command="comment-resolve"]')).toBe(1)
  expect(inMenu('[data-test-id="context-duplicate"]')).toBe(0)
  expect(inMenu('[data-command="comments-hide"]')).toBe(1)

  pressMouse(
    expectDefined(menu.querySelector<HTMLElement>('[data-command="comment-delete"]'), 'Delete')
  )
  await settleFully(ws.canvas)
  const confirm = expectDefined(
    document.querySelector<HTMLElement>('[role=alertdialog]'),
    'confirmation'
  )
  const remove = [...confirm.querySelectorAll('button')].find(
    (entry) => entry.textContent?.trim() === 'Delete'
  )
  pressMouse(expectDefined(remove, 'Delete button'))
  await until(() => pins().length === 0)
  expect(items()).toHaveLength(0)
})

/** A rectangle at a canvas point, out of the way of the pins the other tests place. */
function addRect(ws: CommentsWorkspace, x: number, y: number) {
  return ws.store.graph.createNode('RECTANGLE', ws.store.state.currentPageId, {
    x,
    y,
    width: 80,
    height: 60,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  }).id
}

function rightClick(ws: CommentsWorkspace, at: Vector) {
  ws.canvas.canvas.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: at.x,
      clientY: at.y
    })
  )
  return settleFully(ws.canvas)
}

const menuItem = (testId: string) =>
  document.querySelectorAll(`[role=menu] [data-test-id="${testId}"]`)

// In Figma, the Comment tool's right-click selects the layer under it and opens a short menu.
test('right-clicking a layer in the Comment tool selects it and opens a short layer menu', async () => {
  workspace = await openCommentsWorkspace()
  const ws = workspace
  const first = addRect(ws, 5000, 5000)
  const second = addRect(ws, 5200, 5000)
  ws.store.centerOn(5140, 5030)
  const onSecond = onScreen(ws.store, { x: 5240, y: 5030 })
  const empty = onScreen(ws.store, { x: 5140, y: 5200 })
  ws.store.select([first])
  commentTool().click()
  await ws.settle()

  await rightClick(ws, onSecond)
  expect(menuItem('context-toggle-visibility')).toHaveLength(1)
  expect(menuItem('context-toggle-lock')).toHaveLength(1)
  expect(menuItem('context-hide-comments')).toHaveLength(1)
  expect(menuItem('context-copy')).toHaveLength(0)
  expect([...ws.store.state.selectedIds]).toEqual([second])
  await closeMenus(ws.canvas)
  expect(document.querySelector('[role=menu]')).toBeNull()
  expect(pressed(commentTool())).toBe('true')

  // Over empty canvas the selection stays, and the menu offers only how the canvas looks.
  await rightClick(ws, empty)
  expect(menuItem('context-toggle-ui')).toHaveLength(1)
  expect(menuItem('context-toggle-visibility')).toHaveLength(0)
  expect([...ws.store.state.selectedIds]).toEqual([second])
  await closeMenus(ws.canvas)
  expect(document.querySelector('[role=menu]')).toBeNull()
  expect(composerNamed('Add a comment')).toBeNull()
})

test('presses on a guide in the Comment tool keep it selected and place a comment', async () => {
  workspace = await openCommentsWorkspace()
  const ws = workspace
  // A guide dragged out of the ruler stays selected as it is let go.
  dragOnCanvas(ws.canvas.canvas, { x: RULER_SIZE / 2, y: 300 }, { x: 400, y: 300 })
  await ws.settle()
  const guideSelection = ws.store.state.guides.selected
  expect(guideSelection).not.toBeNull()
  const guides = () => ws.store.graph.getNode(ws.store.state.currentPageId)?.guides
  const placed = structuredClone(guides())

  commentTool().click()
  await ws.settle()
  dragOnCanvas(ws.canvas.canvas, { x: 400, y: 300 }, { x: 400, y: 300 }, 1)
  expect(ws.store.state.guides.selected).toEqual(guideSelection)

  dragOnCanvas(ws.canvas.canvas, { x: 400, y: 300 }, { x: 440, y: 300 })
  await ws.settle()
  const composer = expectDefined(composerNamed('Add a comment'), 'composer')
  expect(document.activeElement).toBe(composer)
  expect(ws.store.state.guides.selected).toEqual(guideSelection)
  // The press placed a comment instead of dragging the guide.
  expect(guides()).toEqual(placed)
})

test('double-clicking text does not start editing in the Comment tool', async () => {
  workspace = await openCommentsWorkspace()
  const ws = workspace
  const text = ws.store.graph.createNode('TEXT', ws.store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 180,
    height: 40,
    text: 'Comment mode text'
  })
  commentTool().click()
  await ws.settle()
  const at = onScreen(ws.store, { x: text.x + 10, y: text.y + 10 })
  ws.canvas.dblclick(at.x, at.y)
  await ws.settle()
  expect(ws.store.state.editingTextId).toBeNull()
})

test('middle mouse pans the canvas while the Comment tool is selected', async () => {
  const ws = await withComments({ x: 200, y: 180 })
  const before = { x: ws.store.state.panX, y: ws.store.state.panY }
  const pinsLayer = expectDefined(pins()[0]?.parentElement, 'pins layer')
  const layerBefore = pinsLayer.style.transform

  dragOnCanvas(ws.canvas.canvas, { x: 900, y: 700 }, { x: 960, y: 745 }, 1)
  await ws.settle()
  expect({ x: ws.store.state.panX - before.x, y: ws.store.state.panY - before.y }).toEqual({
    x: 60,
    y: 45
  })
  expect(pinsLayer.style.transform).not.toBe(layerBefore)
  expect(composerNamed('Add a comment')).toBeNull()
})

// Zoomed out, pins that crowd each other show as one bubble with their count, as in Figma, and
// clicking it zooms in until they part.
test('crowded pins gather into a count bubble that zooms in when clicked', async () => {
  workspace = await openCommentsWorkspace()
  const ws = workspace
  const view = (zoom: number) => {
    ws.store.centerOn(9000, 9000, zoom)
    return ws.settle()
  }
  await view(1)
  commentTool().click()
  await ws.settle()
  for (const [dx, dy] of [
    [0, 0],
    [30, 40],
    [70, 10]
  ] as const) {
    await placeComment(ws, 600 + dx, 400 + dy, `crowd ${dx}`)
    pressKey(expectDefined(composerNamed('Reply'), 'reply'), 'Escape')
    await ws.settle()
  }
  const before = pins().length
  expect(clusters()).toHaveLength(0)

  await view(0.25)
  const [bubble] = clusters()
  expect(clusters()).toHaveLength(1)
  expect(bubble?.textContent?.trim()).toBe('3')
  expect(bubble?.getAttribute('aria-label')).toMatch(/3/)
  expect(pins()).toHaveLength(before - 3)

  pressMouse(expectDefined(bubble, 'cluster'))
  await until(() => clusters().length === 0)
  expect(pins()).toHaveLength(before)
  expect(ws.store.state.zoom).toBeGreaterThan(0.5)

  // From the keyboard, focus moves on to a pin the cluster held.
  await view(0.25)
  const focused = expectDefined(clusters()[0], 'cluster')
  focused.focus()
  focused.click()
  await until(() => clusters().length === 0)
  await until(() => document.querySelectorAll('[data-thread-id]:focus').length === 1)
})

// A pin keeps its place among the others while pressed, so it keeps the pointer and the drag ends
// on release instead of following the cursor.
test('a pin dragged among others drops on release', async () => {
  const ws = await withComments({ x: 600, y: 400 }, { x: 630, y: 440 }, { x: 670, y: 410 })
  const pin = expectDefined(pins().at(-1), 'last pin')
  const start = { x: numeric(pin.style.left), y: numeric(pin.style.top) }

  dragPin(pin, { x: 100, y: 100 }, { x: 140, y: 140 })
  await ws.settle()
  // The pin is the same element as before: moving it never left the pointer's hands.
  expect(pins().at(-1)).toBe(pin)
  const dropped = tip(pin)
  expect(dropped.x - start.x).toBeGreaterThan(20)

  const move = new PointerEvent('pointermove', {
    bubbles: true,
    pointerType: 'mouse',
    pointerId: 1,
    clientX: 400,
    clientY: 300
  })
  pin.dispatchEvent(move)
  await ws.settle()
  expect(tip(pin).x).toBe(dropped.x)
  expect(document.querySelectorAll('[data-slot="comment-pin"][data-dragging]')).toHaveLength(0)
})
