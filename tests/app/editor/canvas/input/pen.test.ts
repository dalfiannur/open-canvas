import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { show } from '#tests/helpers/components/canvas-view'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: CanvasInput

afterEach(() => canvas.unmount())

async function setup(): Promise<EditorStore> {
  const store = createEditorStore()
  await attachCanvas(store)
  canvas = await mountCanvasInput(store)
  show(store, { zoom: 1, panX: 0, panY: 0 })
  store.setTool('PEN')
  return store
}

/** A press at a point, dragged by `dx`, `dy`, and let go. */
function dragOut(x: number, y: number, dx: number, dy: number) {
  canvas.move(x, y)
  canvas.down()
  for (let step = 1; step <= 6; step++) canvas.move(x + (dx * step) / 6, y + (dy * step) / 6)
  canvas.up()
}

// Mirrored zero handles are -0; the path is the same.
const plain = (numbers: number[]) => numbers.map((n) => n + 0)

describe('continuing a path', () => {
  // Figma desktop 126: continuing a path, the point the pen draws from is solid, the segment to the
  // cursor is blue, and a cursor within 4 pixels of a vertex's y snaps to it with a guide.
  test('the pen previews a continued path and lines the next point up with its vertices', async () => {
    const store = await setup()
    const straight = { tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
    const vector = store.graph.createNode('VECTOR', store.state.currentPageId, {
      name: 'Open path',
      x: 100,
      y: 80,
      width: 200,
      height: 120,
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          align: 'CENTER',
          weight: 1
        }
      ],
      vectorNetwork: {
        vertices: [
          { x: 0, y: 120 },
          { x: 100, y: 0 },
          { x: 200, y: 120 }
        ],
        segments: [
          { start: 0, end: 1, ...straight },
          { start: 1, end: 2, ...straight }
        ],
        regions: []
      }
    })
    store.enterNodeEditMode(vector.id)
    store.setTool('PEN')

    canvas.click(300, 200)
    canvas.move(380, 83)

    expect([store.state.penCursorX, store.state.penCursorY]).toEqual([380, 80])
    expect(store.state.snapGuides).toEqual([
      { axis: 'y', position: 80, from: 200, to: 380, marks: [380, 200] }
    ])
  })
})

describe('closing and handles', () => {
  // Figma desktop 126: a press on the first point closes a path of two points; the closing segment
  // leaves the last point along the handle dragged out of it, and arrives along the mirror of a
  // drag at the first point, which points the way the path carries on.
  test('the pen closes a two-point path along the last handle and the closing drag', async () => {
    const store = await setup()

    canvas.click(100, 100)
    dragOut(300, 100, 0, 60)
    dragOut(100, 100, 0, -60)

    const [id] = store.state.selectedIds
    const network = store.graph.getNode(id)?.vectorNetwork
    expect({
      tool: store.state.activeTool,
      segments: network?.segments.map((s) =>
        plain([s.start, s.end, s.tangentStart.x, s.tangentStart.y, s.tangentEnd.x, s.tangentEnd.y])
      ),
      regions: network?.regions.length
    }).toEqual({
      tool: 'SELECT',
      segments: [
        [0, 1, 0, 0, 0, -60],
        [1, 0, 0, 60, 0, 60]
      ],
      regions: 1
    })
  })

  // A drag that comes back to its point leaves no handle, as one that never left; only a press that
  // never passed the drag threshold counts as a click.
  test('the pen drags a handle back to nothing', async () => {
    const store = await setup()

    canvas.click(100, 100)
    canvas.move(300, 100)
    canvas.down()
    for (let step = 1; step <= 6; step++) canvas.move(300 + 10 * step, 100)
    for (let step = 1; step <= 6; step++) canvas.move(360 - 10 * step, 100)
    canvas.up()

    const pen = store.state.penState
    const segment = pen?.segments[0]
    expect({
      out: pen?.dragTangent ? Math.hypot(pen.dragTangent.x, pen.dragTangent.y) : null,
      into: segment ? Math.hypot(segment.tangentEnd.x, segment.tangentEnd.y) : null
    }).toEqual({ out: 0, into: 0 })
  })

  // A press that lands beside the first point snaps to it; a pixel of movement after it is still a
  // click, so the closing segment comes in straight.
  test('the pen closes with a click pressed beside the first point', async () => {
    const store = await setup()

    canvas.click(100, 100)
    canvas.click(300, 100)
    canvas.move(105, 100)
    canvas.down()
    canvas.move(106, 100)
    canvas.up()

    const [id] = store.state.selectedIds
    const segment = store.graph.getNode(id)?.vectorNetwork?.segments.at(-1)
    expect(
      segment && { end: segment.end, into: Math.hypot(segment.tangentEnd.x, segment.tangentEnd.y) }
    ).toEqual({ end: 0, into: 0 })
  })

  // Figma desktop 126: a press back on the last point, the start included, keeps the point and the
  // handle into it, and its drag sets the outgoing handle again.
  test('the pen drags the last point out again when it is pressed', async () => {
    const store = await setup()

    dragOut(100, 100, 60, 0)
    dragOut(100, 100, 0, 60)
    dragOut(300, 100, 60, 0)
    dragOut(300, 100, 0, 60)
    canvas.click(300, 300)

    const state = store.state.penState
    expect({
      points: state?.vertices.length,
      segments: state?.segments.map((s) =>
        plain([s.tangentStart.x, s.tangentStart.y, s.tangentEnd.x, s.tangentEnd.y])
      )
    }).toEqual({
      points: 3,
      segments: [
        [0, 60, -60, 0],
        [0, 60, 0, 0]
      ]
    })
  })
})

// Figma desktop 126: each pen point is an undo step, and undo after the path ends draws on again.
test('undo takes back pen points one by one, also after the path ends', async () => {
  const store = await setup()
  const read = () => ({
    points: store.state.penState?.vertices.length ?? 0,
    tool: store.state.activeTool,
    layers: store.graph.getChildren(store.state.currentPageId).length
  })

  canvas.click(100, 100)
  canvas.click(300, 100)
  canvas.click(300, 300)
  canvas.pressMod('KeyZ')
  expect(read()).toEqual({ points: 2, tool: 'PEN', layers: 0 })
  canvas.pressMod('KeyZ', { shiftKey: true })
  expect(read()).toEqual({ points: 3, tool: 'PEN', layers: 0 })

  canvas.press('Escape')
  expect(read()).toEqual({ points: 0, tool: 'SELECT', layers: 1 })
  canvas.pressMod('KeyZ')
  expect(read()).toEqual({ points: 3, tool: 'PEN', layers: 0 })
  canvas.pressMod('KeyZ')
  expect(read()).toEqual({ points: 2, tool: 'PEN', layers: 0 })
  canvas.click(100, 300)
  expect(read()).toEqual({ points: 3, tool: 'PEN', layers: 0 })
})
