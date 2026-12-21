import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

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

function children(c: CanvasInput) {
  return c.store.graph.getChildren(c.store.state.currentPageId)
}

function selected(c: CanvasInput) {
  const [id] = c.store.state.selectedIds
  return expectDefined(id ? c.store.graph.getNode(id) : undefined, 'selected layer')
}

/** One 80×80 rectangle drawn at (100, 100) and selected by a click, as the specs begin. */
async function withRect() {
  const c = await openCanvas()
  c.draw('KeyR', 100, 100, 80, 80)
  c.click(140, 140)
  return c
}

describe('selecting with the pointer', () => {
  test('a marquee selects the two rectangles it encloses', async () => {
    const c = await openCanvas()
    c.draw('KeyR', 100, 100, 80, 80)
    c.draw('KeyR', 250, 100, 80, 80)
    c.press('Escape')

    c.drag({ x: 70, y: 70 }, { x: 370, y: 230 })

    expect(c.store.state.selectedIds.size).toBe(2)
  })

  test('a marquee on an empty area deselects', async () => {
    const c = await openCanvas()
    c.draw('KeyR', 100, 100, 80, 80)
    c.draw('KeyR', 250, 100, 80, 80)
    c.click(140, 140)
    expect(c.store.state.selectedIds.size).toBeGreaterThan(0)

    c.drag({ x: 500, y: 450 }, { x: 620, y: 570 })

    expect(c.store.state.selectedIds.size).toBe(0)
  })

  test('Shift+click on a selected layer deselects it on release', async () => {
    const c = await withRect()

    c.hold('Shift')
    c.move(140, 140)
    c.down()
    expect(c.store.state.selectedIds.size).toBe(1)
    c.up()
    c.release('Shift')

    expect(c.store.state.selectedIds.size).toBe(0)
  })

  test('Shift+click on another layer adds it to the selection', async () => {
    const c = await openCanvas()
    c.draw('KeyR', 100, 100, 80, 80)
    c.draw('KeyR', 300, 100, 80, 80)
    c.click(140, 140)

    c.hold('Shift')
    c.click(340, 140)
    c.release('Shift')

    expect(c.store.state.selectedIds.size).toBe(2)
  })
})

describe('moving and duplicating', () => {
  test('Alt+drag duplicates the layer', async () => {
    const c = await withRect()
    const before = children(c).length

    c.hold('Alt')
    c.drag({ x: 140, y: 140 }, { x: 280, y: 140 })
    c.release('Alt')

    expect(children(c)).toHaveLength(before + 1)
  })

  test('Alt+Shift+drag on a selected layer duplicates it along one axis', async () => {
    const c = await withRect()
    const rect = selected(c)
    const { id, x, y } = rect
    const before = children(c).length

    c.hold('Alt')
    c.hold('Shift')
    c.drag({ x: 140, y: 140 }, { x: 290, y: 170 })
    c.release('Shift')
    c.release('Alt')

    const layers = children(c)
    expect(layers).toHaveLength(before + 1)
    expect(layers.find((child) => child.id === id)).toMatchObject({ x, y })
    const copy = selected(c)
    expect(copy.id).not.toBe(id)
    expect(copy).toMatchObject({ x: x + 150, y })
  })

  test('Shift+drag on a selected layer moves it along one axis and keeps it selected', async () => {
    const c = await withRect()
    const { id, x, y } = selected(c)

    c.hold('Shift')
    c.drag({ x: 140, y: 140 }, { x: 290, y: 170 })
    c.release('Shift')

    expect(selected(c)).toMatchObject({ id, x: x + 150, y })
    expect(c.store.state.selectedIds.size).toBe(1)
  })

  test('the duplicate shortcut adds a layer', async () => {
    const c = await openCanvas()
    c.draw('KeyR', 200, 200, 80, 80)
    c.click(240, 240)
    const before = children(c).length

    c.pressMod('KeyD')

    expect(children(c)).toHaveLength(before + 1)
  })
})

describe('resizing and rotating', () => {
  test('dragging a corner handle grows the layer', async () => {
    const c = await openCanvas()
    c.draw('KeyR', 100, 100, 100, 100)
    c.click(150, 150)
    const { width, height } = selected(c)

    c.drag({ x: 200, y: 200 }, { x: 250, y: 250 })

    expect(selected(c).width).toBeGreaterThan(width + 20)
    expect(selected(c).height).toBeGreaterThan(height + 20)
  })

  test('snapping preferences control pixel alignment, and Control bypasses it', async () => {
    const c = await openCanvas()
    const { store } = c
    store.state.snappingPreferences = { geometry: true, objects: false, pixelGrid: false }
    store.select([store.createShape('RECTANGLE', 100.25, 100.25, 100, 100)])

    c.drag({ x: 200.25, y: 200.25 }, { x: 206.25, y: 207.25 }, 5)
    expect(selected(c)).toMatchObject({ width: 106, height: 107 })

    store.state.snappingPreferences.pixelGrid = true
    c.drag({ x: 206.25, y: 207.25 }, { x: 212.25, y: 214.25 }, 5)
    // Snapping rounds the size, as Figma does, and the layer keeps its fractional position.
    expect(selected(c)).toMatchObject({ x: 100.25, width: 112, height: 114 })

    c.move(212, 214)
    c.down()
    c.hold('Control')
    c.glide({ x: 218, y: 221 }, 5)
    c.release('Control')
    c.up()
    expect(selected(c)).toMatchObject({ width: 118, height: 121 })
  })

  /** The rotation handle of the selected layer: 24 px above the middle of its top edge. */
  function rotationHandle(c: CanvasInput) {
    const { id } = selected(c)
    const node = selected(c)
    const abs = c.store.graph.getAbsolutePosition(id)
    const { zoom, panX, panY } = c.store.state
    return {
      x: (abs.x + node.width / 2) * zoom + panX,
      y: abs.y * zoom + panY - 24
    }
  }

  test('dragging the rotation handle rotates the layer', async () => {
    const c = await openCanvas()
    c.draw('KeyR', 200, 200, 100, 100)
    c.click(250, 250)
    const { id } = selected(c)
    const initial = selected(c).rotation

    const handle = rotationHandle(c)
    c.move(handle.x, handle.y)
    c.drag(handle, { x: handle.x + 60, y: handle.y + 60 }, 15)

    expect(c.store.graph.getNode(id)?.rotation ?? 0).not.toBe(initial)
  })

  test('a rotation drag exposes the live rotation preview until it ends', async () => {
    const c = await openCanvas()
    c.draw('KeyR', 200, 200, 100, 100)
    c.click(250, 250)

    const handle = rotationHandle(c)
    c.move(handle.x, handle.y)
    c.down()
    c.glide({ x: handle.x + 60, y: handle.y + 60 }, 15)
    expect(c.store.state.rotationPreview).not.toBeNull()

    c.up()
    expect(c.store.state.rotationPreview).toBeNull()
  })
})

describe('layers inside a frame', () => {
  /**
   * A 240×160 frame turned by `rotation` holding a 60×40 rectangle, and where the rectangle and
   * the frame's empty corner are drawn.
   */
  async function frameChild(rotation: number) {
    const c = await openCanvas()
    const { store } = c
    const frameId = store.createShape('FRAME', 180, 160, 240, 160)
    store.updateNode(frameId, { rotation })
    const rectId = store.createShape('RECTANGLE', 245, 205, 60, 40)
    store.graph.reparentNode(rectId, frameId)
    store.updateNode(rectId, { x: 65, y: 45 })
    store.select([])

    const frame = expectDefined(store.graph.getNode(frameId), 'frame')
    const child = expectDefined(store.graph.getNode(rectId), 'rectangle')
    // The frame sits on the page, so its own position is where it starts, turned or not.
    const frameAbs = { x: frame.x, y: frame.y }
    const cx = frameAbs.x + frame.width / 2
    const cy = frameAbs.y + frame.height / 2
    const dx = frameAbs.x + child.x + child.width / 2 - cx
    const dy = frameAbs.y + child.y + child.height / 2 - cy
    const rad = (frame.rotation * Math.PI) / 180
    return {
      c,
      childId: rectId,
      hit: {
        x: cx + dx * Math.cos(rad) - dy * Math.sin(rad),
        y: cy + dx * Math.sin(rad) + dy * Math.cos(rad)
      },
      miss: { x: frameAbs.x + 20, y: frameAbs.y + 20 },
      // Inside the rectangle's box before the frame turns, outside it after.
      ghost: { x: frameAbs.x + 66, y: frameAbs.y + 46 }
    }
  }

  test.each([
    ['without rotation', 0],
    ['rotated', 35]
  ])('children keep the correct hover and click area %s', async (_name, rotation) => {
    const { c, childId, hit, miss, ghost } = await frameChild(rotation)

    c.move(hit.x, hit.y)
    expect(c.store.state.hoveredNodeId).toBe(childId)

    c.move(ghost.x, ghost.y)
    expect(c.store.state.hoveredNodeId === childId).toBe(rotation === 0)

    c.click(hit.x, hit.y)
    expect(c.store.state.selectedIds).toEqual(new Set([childId]))

    c.move(miss.x, miss.y)
    expect(c.store.state.hoveredNodeId).not.toBe(childId)
  })
})
