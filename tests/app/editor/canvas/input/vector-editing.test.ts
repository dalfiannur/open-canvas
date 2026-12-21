import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import {
  createComponentVectorScene,
  createLineScene
} from '#tests/helpers/canvas/vector-edit/scene'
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
  return store
}

/** The open path's points, rounded to whole pixels, and whether redo has a step. */
function pathState(store: EditorStore) {
  const vertices = store.getNodeEditState()?.vertices ?? []
  return {
    points: vertices.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })),
    canRedo: store.undo.canRedo
  }
}

/** A press at `from`, held down while the pointer moves to `to` in `steps`, and released there. */
function dragPoint(from: [number, number], to: [number, number], steps: number) {
  canvas.move(...from)
  canvas.down()
  for (let step = 1; step <= steps; step++) {
    canvas.move(
      from[0] + ((to[0] - from[0]) * step) / steps,
      from[1] + ((to[1] - from[1]) * step) / steps
    )
  }
  canvas.up()
}

const zero = { x: 0, y: 0 }

describe('Pen-created paths', () => {
  test('a Pen-created Bézier commits a vertex drag on mouseup', async () => {
    const store = await setup()
    store.setTool('PEN')

    canvas.click(180, 180)
    dragPoint([240, 140], [280, 120], 4)
    dragPoint([420, 320], [460, 360], 4)
    expect(store.state.activeTool).toBe('PEN')
    expect(store.state.penState?.vertices.length ?? 0).toBeGreaterThanOrEqual(2)
    store.penCommit(false)

    const vector = store.graph
      .getChildren(store.state.currentPageId)
      .find((node) => node.type === 'VECTOR')
    if (!vector) throw new Error('Pen did not create a vector')
    store.enterNodeEditMode(vector.id)

    const before = vector.vectorNetwork?.vertices[0]
    const point = store.getNodeEditState()?.vertices[0]
    if (!point || !before) throw new Error('Vector edit state unavailable')
    const start = { x: point.x, y: point.y }
    dragPoint([start.x, start.y], [start.x + 35, start.y + 20], 5)

    const edit = store.getNodeEditState()
    expect(edit).not.toBeNull()
    expect(edit?.vertices[0]).not.toEqual(before)
    expect(store.graph.getNode(vector.id)?.vectorNetwork?.vertices[0]).not.toEqual(before)
    expect({ x: edit?.vertices[0].x, y: edit?.vertices[0].y }).toEqual({
      x: start.x + 35,
      y: start.y + 20
    })
  })
})

describe('dragging points and segments', () => {
  test('dragging a vector point snaps to sibling bounds and clears guides on release', async () => {
    const store = await setup()
    const pageId = store.state.currentPageId
    const vector = store.graph.createNode('VECTOR', pageId, {
      name: 'Snap source',
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: zero, tangentEnd: zero },
          { start: 1, end: 2, tangentStart: zero, tangentEnd: zero }
        ],
        regions: []
      }
    })
    store.graph.createNode('RECTANGLE', pageId, {
      name: 'Snap target',
      x: 300,
      y: 80,
      width: 100,
      height: 140
    })
    store.enterNodeEditMode(vector.id)

    canvas.move(100, 100)
    canvas.down()
    for (let step = 1; step <= 12; step++) canvas.move(100 + (197 * step) / 12, 100)

    expect(store.getNodeEditState()?.vertices[0]).toMatchObject({ x: 300, y: 100 })
    expect(store.state.snapGuides).toContainEqual({ axis: 'x', position: 300, from: 80, to: 220 })

    canvas.up()
    expect(store.state.snapGuides).toHaveLength(0)
    const edit = store.getNodeEditState()
    expect(edit).not.toBeNull()
    expect(edit?.vertices[0]).toMatchObject({ x: 300, y: 100 })
    expect(store.graph.getNode(vector.id)?.vectorNetwork?.vertices[0]).not.toBeNull()
    const committed = edit?.vertices[0] && { ...edit.vertices[0] }
    for (let step = 1; step <= 5; step++) {
      canvas.move(300 + (120 * step) / 5, 100 + (160 * step) / 5)
    }
    expect(store.getNodeEditState()?.vertices[0]).toEqual(committed)

    canvas.move(300, 100)
    canvas.down()
    canvas.hold('Control')
    for (let step = 1; step <= 3; step++) canvas.move(300 - step, 100)
    expect(store.getNodeEditState()?.vertices[0]).toMatchObject({ x: 297, y: 100 })
    expect(store.state.snapGuides).toEqual([])
    canvas.release('Control')
    canvas.up()
  })

  // Figma desktop 126: dragging a straight segment puts a point where it was pressed and drags it.
  test('dragging a straight segment bends it at a new point', async () => {
    const store = await setup()
    const vector = store.graph.createNode('VECTOR', store.state.currentPageId, {
      name: 'Line',
      x: 100,
      y: 100,
      width: 100,
      height: 1,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: zero, tangentEnd: zero }],
        regions: []
      }
    })
    store.enterNodeEditMode(vector.id)

    dragPoint([130, 100], [130, 60], 8)

    const edit = store.getNodeEditState()
    expect({
      vertices: edit?.vertices.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })),
      segments: edit?.segments.length,
      selected: [...(edit?.selectedVertexIndices ?? [])]
    }).toEqual({
      vertices: [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
        { x: 130, y: 60 }
      ],
      segments: 2,
      selected: [2]
    })
  })
})

describe('undo in vector edit mode', () => {
  // Undo mid-drag takes back the drag so far; the moves and release after it change nothing.
  test('undo during a point drag in vector edit mode ends the drag', async () => {
    const store = await setup()
    const { line } = createLineScene(store.graph, store.state.currentPageId)
    store.enterNodeEditMode(line)

    canvas.move(200, 100)
    canvas.down()
    for (let step = 1; step <= 6; step++) canvas.move(200, 100 + (40 * step) / 6)
    expect(pathState(store).points[1]).toEqual({ x: 200, y: 140 })
    canvas.pressMod('KeyZ')
    for (let step = 1; step <= 6; step++) canvas.move(200 + (40 * step) / 6, 140 + (40 * step) / 6)
    canvas.up()

    expect(pathState(store)).toEqual({
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 100 }
      ],
      canRedo: true
    })
  })

  // Figma desktop 126: undo after leaving opens the path again, then takes back its changes one by
  // one, and undo past the first change leaves it.
  test('undo after leaving vector edit mode opens the path again and steps back through it', async () => {
    const store = await setup()
    const { line } = createLineScene(store.graph, store.state.currentPageId)
    store.enterNodeEditMode(line)
    const end = () => {
      const point = store.getNodeEditState()?.vertices[1]
      return point ? [Math.round(point.x), Math.round(point.y)] : null
    }

    dragPoint([200, 100], [200, 140], 8)
    canvas.press('Enter')
    expect(end()).toBeNull()

    canvas.pressMod('KeyZ')
    expect(end()).toEqual([200, 140])
    canvas.pressMod('KeyZ')
    expect(end()).toEqual([200, 100])
    canvas.pressMod('KeyZ')
    expect(end()).toBeNull()

    for (let i = 0; i < 3; i++) canvas.pressMod('KeyZ', { shiftKey: true })
    expect(end()).toBeNull()
    const [first] = store.graph.getChildren(store.state.currentPageId)
    expect(Math.round(first?.height ?? 0)).toBe(40)
  })
})

describe('Enter on a layer', () => {
  test('Enter opens a selected vector’s path, but not one an instance draws from its component', async () => {
    const store = await setup()
    const ids = createComponentVectorScene(store.graph, store.state.currentPageId)
    const editedAfterEnter = (id: string) => {
      store.select([id])
      canvas.press('Enter')
      const edited = store.state.nodeEditState?.nodeId ?? null
      store.exitNodeEditMode(true)
      return edited
    }
    expect(editedAfterEnter(ids.vector)).toBe(ids.vector)
    expect(editedAfterEnter(ids.copy)).toBeNull()
  })
})
