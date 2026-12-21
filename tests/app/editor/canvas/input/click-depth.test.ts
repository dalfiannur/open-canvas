import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import {
  createClickDepthCards,
  createComponentChart,
  createNestedBoard
} from '#tests/helpers/canvas/click-depth/scene'
import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { at, pageAt, show } from '#tests/helpers/components/canvas-view'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

// Matches Figma desktop 126 with the same pointer input: the gaps and padding of a top-level auto
// layout frame select, highlight, and drag it, while those of a plain top-level frame are background.

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: CanvasInput

afterEach(() => canvas.unmount())

async function setup() {
  const store = createEditorStore()
  await attachCanvas(store)
  canvas = await mountCanvasInput(store)
  show(canvas.store, { zoom: 1, panX: 0, panY: 0 })
  return canvas.store
}

const selected = () => [...canvas.store.state.selectedIds]
const hovered = () => canvas.store.state.hoveredNodeId

describe('top-level auto layout frames', () => {
  test('hovering and clicking the empty area of a top-level auto layout frame selects it', async () => {
    const store = await setup()
    const { auto } = createClickDepthCards(store.graph, store.state.currentPageId)
    const gap = at(store, auto, 100, 200)

    canvas.move(gap.x, gap.y)
    expect(hovered()).toBe(auto)

    canvas.click(gap.x, gap.y)
    expect(selected()).toEqual([auto])
  })

  test('a click on a layer in a top-level auto layout frame still selects the layer', async () => {
    const store = await setup()
    const { auto } = createClickDepthCards(store.graph, store.state.currentPageId)
    const button = at(store, auto, 100, 108)
    const [, buttonId] = store.graph.getChildren(auto).map((node) => node.id)

    canvas.click(button.x, button.y)
    expect(selected()).toEqual([buttonId])
  })

  test('dragging the empty area of a top-level auto layout frame moves it', async () => {
    const store = await setup()
    const { auto } = createClickDepthCards(store.graph, store.state.currentPageId)
    const gap = at(store, auto, 100, 200)

    canvas.drag(gap, { x: gap.x + 60, y: gap.y + 40 })
    const node = store.graph.getNode(auto)
    expect({ x: node?.x, y: node?.y }).toEqual({ x: 160, y: 140 })
    expect(selected()).toEqual([auto])
  })

  test('the empty area of a plain top-level frame stays background', async () => {
    const store = await setup()
    const { plain } = createClickDepthCards(store.graph, store.state.currentPageId)
    const gap = at(store, plain, 100, 200)

    canvas.move(gap.x, gap.y)
    expect(hovered()).toBeNull()

    canvas.click(gap.x, gap.y)
    expect(selected()).toEqual([])

    canvas.drag(gap, { x: gap.x + 60, y: gap.y + 40 })
    const node = store.graph.getNode(plain)
    expect({ x: node?.x, y: node?.y }).toEqual({ x: 400, y: 100 })
  })
})

describe('depth by clicks', () => {
  test('clicks keep the selected layer and double-clicks go one level deeper each', async () => {
    const store = await setup()
    const ids = createNestedBoard(store.graph, store.state.currentPageId)
    const point = at(store, ids.label, 20, 20)

    // The board is top-level, so its child is one click away; a selected frame keeps its children
    // a double-click away, as in Figma.
    for (let i = 0; i < 2; i++) {
      canvas.click(point.x, point.y)
      expect(selected()).toEqual([ids.grid])
    }
    for (const expected of [ids.cell, ids.label]) {
      canvas.dblclick(point.x, point.y)
      expect(selected()).toEqual([expected])
    }
  })

  test('a run of quick clicks goes one level deeper on each click after the first', async () => {
    const store = await setup()
    const ids = createNestedBoard(store.graph, store.state.currentPageId)
    const point = at(store, ids.label, 20, 20)
    // Click, double-click, and a third click of the same run, each within the multi-click window.
    canvas.move(point.x, point.y)
    for (let click = 1; click <= 3; click++) {
      canvas.down(undefined, click)
      canvas.up(click)
    }
    expect(selected()).toEqual([ids.label])
  })

  test('holding Cmd hovers the deepest layer, the one a Cmd-click selects', async () => {
    const store = await setup()
    const ids = createNestedBoard(store.graph, store.state.currentPageId)
    const point = at(store, ids.label, 20, 20)

    canvas.move(point.x, point.y)
    expect(hovered()).toBe(ids.grid)
    canvas.hold('Meta')
    expect(hovered()).toBe(ids.label)
    canvas.release('Meta')
    expect(hovered()).toBe(ids.grid)
  })
})

// Measured in Figma desktop 126 on the shadcn kit's line chart: from the selected component,
// double-clicks on its curve go one level each, to the group and then the curve, at any zoom.
// Zoomed out, the curve's 2-unit stroke is under a pixel wide, so the click is taken within a few
// screen pixels of it, as a press is.
test('double-clicks drill to a thin unfilled curve in a component when zoomed out', async () => {
  const store = await setup()
  const { component, group, curve } = createComponentChart(store.graph, store.state.currentPageId)
  show(store, { zoom: 0.44, panX: 0, panY: 0 })
  // On the curve's apex, 2 screen pixels below its centre line: 4.5 units at 44%.
  const apex = at(store, component, 20 + 150, 60 + 0)
  const point = { x: apex.x, y: apex.y + 2 }
  // The press lands on the curve, which is under a pixel wide, from a few pixels away.
  const onPage = pageAt(store, point.x, point.y)
  expect(store.hitTestAtPoint(onPage.x, onPage.y, true)?.id).toBe(curve)

  canvas.click(point.x, point.y)
  expect(selected()).toEqual([component])

  canvas.dblclick(point.x, point.y)
  expect(selected()).toEqual([group])

  canvas.dblclick(point.x, point.y)
  expect(selected()).toEqual([curve])
})

// Measured in Figma desktop 126 (scratch/pr-oracle/nav-keys.ts): Escape clears the selection at
// any depth, and Shift+Enter is the way up a level.
describe('selection keys', () => {
  test('Escape inside an entered container clears the selection', async () => {
    const store = await setup()
    const { grid, cell, label } = createNestedBoard(store.graph, store.state.currentPageId)
    const point = at(store, label, 20, 20)

    canvas.click(point.x, point.y)
    expect(selected()).toEqual([grid])
    canvas.dblclick(point.x, point.y)
    expect(selected()).toEqual([cell])
    expect(store.state.enteredContainerId).toBe(grid)

    canvas.press('Escape')
    expect(selected()).toEqual([])
    expect(store.state.enteredContainerId).toBeNull()
  })

  test('Shift+Enter after a click on a nested layer selects its parent', async () => {
    const store = await setup()
    const { plain } = createClickDepthCards(store.graph, store.state.currentPageId)
    const button = at(store, plain, 100, 108)

    canvas.click(button.x, button.y)
    canvas.press('Enter', { shiftKey: true })
    expect(selected()).toEqual([plain])
  })
})
