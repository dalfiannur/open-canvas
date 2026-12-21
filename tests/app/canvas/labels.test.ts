import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  closeCanvases,
  installCanvasDom,
  openCanvas,
  type CanvasInput
} from '#tests/helpers/components/canvas-input'
import { uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installCanvasDom)
afterAll(uninstallDom)
afterEach(closeCanvases)

function topLevelFrames(c: CanvasInput) {
  return c.store.graph
    .getChildren(c.store.state.currentPageId)
    .filter((node) => node.type === 'FRAME')
}

describe('the name above a frame', () => {
  test('a frame holding a dragged-in frame is selected and moved by its name', async () => {
    const c = await openCanvas()
    c.pickTool('KeyF')
    c.drag({ x: 100, y: 100 }, { x: 500, y: 450 })
    c.pickTool('KeyF')
    c.drag({ x: 650, y: 100 }, { x: 800, y: 250 })
    c.pickTool('KeyV')
    // Drag the second frame by its body into the first.
    c.drag({ x: 725, y: 175 }, { x: 300, y: 280 })

    const [{ id, x, y }] = topLevelFrames(c)
    expect(topLevelFrames(c)).toHaveLength(1)
    c.press('Escape')
    c.press('Escape')
    expect([...c.store.state.selectedIds]).toEqual([])

    // Its body is a background now, as in Figma, so its name is how it is picked.
    const { zoom, panX, panY } = c.store.state
    const name = { x: x * zoom + panX + 6, y: y * zoom + panY - 13 }
    c.click(name.x, name.y)
    expect([...c.store.state.selectedIds]).toEqual([id])

    c.press('Escape')
    c.drag(name, { x: name.x + 80, y: name.y + 40 })
    const [moved] = topLevelFrames(c)
    expect(moved.id).toBe(id)
    expect(moved.x).toBeCloseTo(x + 80, 0)
    expect(moved.y).toBeCloseTo(y + 40, 0)
  })
})

const WHITE = [
  { type: 'SOLID' as const, color: { r: 1, g: 1, b: 1, a: 1 }, visible: true, opacity: 1 }
]

describe('renaming a name on the canvas', () => {
  /** Double-clicks a name and types `to`, which the field's Enter commits. */
  function rename(c: CanvasInput, at: Vector, from: string, to: string) {
    c.dblclick(at.x, at.y)
    const edit = expectDefined(c.input.canvasLabelEdit.value, 'the open name field')
    expect(edit.value).toBe(from)
    expect(c.store.state.renamingLabelId).toBe(edit.nodeId)
    c.input.updateCanvasLabelEdit(to)
    c.input.commitCanvasLabelEdit()
    expect(c.input.canvasLabelEdit.value).toBeNull()
    expect(c.store.state.renamingLabelId).toBeNull()
  }

  test('double-clicking a section title renames it inline', async () => {
    const c = await openCanvas()
    const section = c.store.graph.createNode('SECTION', c.store.state.currentPageId, {
      name: 'Components',
      x: 120,
      y: 160,
      width: 280,
      height: 180,
      fills: [
        { type: 'SOLID', color: { r: 0.37, g: 0.37, b: 0.37, a: 1 }, visible: true, opacity: 1 }
      ]
    })

    rename(c, { x: 128, y: 142 }, 'Components', 'Primitives')

    expect(c.store.graph.getNode(section.id)?.name).toBe('Primitives')
  })

  // Figma desktop 126: the name above a frame or component renames in place and stays selected.
  test('double-clicking a frame or component name renames it inline and keeps it selected', async () => {
    const c = await openCanvas()
    const { store } = c
    const pageId = store.state.currentPageId
    const frame = store.graph.createNode('FRAME', pageId, {
      name: 'Card',
      x: 120,
      y: 160,
      width: 200,
      height: 150,
      fills: WHITE
    })
    const component = store.graph.createNode('COMPONENT', pageId, {
      name: 'Button',
      x: 120,
      y: 400,
      width: 160,
      height: 100,
      fills: WHITE
    })
    store.clearSelection()

    for (const [id, point, from, to] of [
      [frame.id, { x: 126, y: 147 }, 'Card', 'Pricing card'],
      [component.id, { x: 144, y: 388 }, 'Button', 'Primary button']
    ] as const) {
      rename(c, point, from, to)
      expect({
        name: store.graph.getNode(id)?.name,
        selected: [...store.state.selectedIds]
      }).toEqual({
        name: to,
        selected: [id]
      })
    }
  })
})

describe('the strip above a variant', () => {
  test('variants in a component set go unnamed, so a click above one selects nothing', async () => {
    const c = await openCanvas()
    const { store } = c
    const set = store.graph.createNode('COMPONENT_SET', store.state.currentPageId, {
      name: 'Button',
      x: 100,
      y: 100,
      width: 220,
      height: 120,
      fills: [],
      strokes: []
    })
    store.graph.createNode('COMPONENT', set.id, {
      name: 'Primary',
      x: 20,
      y: 40,
      width: 120,
      height: 40,
      cornerRadius: 8,
      fills: [
        { type: 'SOLID', color: { r: 0.25, g: 0.49, b: 0.95, a: 1 }, opacity: 1, visible: true }
      ]
    })
    store.state.zoom = 2
    store.state.panX = 80
    store.state.panY = 80
    store.clearSelection()

    const componentTopY = 80 + (100 + 40) * 2
    const componentLeftX = 80 + (100 + 20) * 2
    // Figma names only the set; the strip above its variant stays empty.
    c.click(componentLeftX + 24, componentTopY - 12)

    expect([...store.state.selectedIds]).toEqual([])
  })
})
