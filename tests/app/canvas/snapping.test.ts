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

/** The selected layer's position. */
function position({ store }: CanvasInput) {
  const [id] = store.state.selectedIds
  const { x, y } = expectDefined(id ? store.graph.getNode(id) : undefined, 'selected layer')
  return { x, y }
}

/** The vertical guides, at an x position; the layers share a top, so their horizontal guides always show. */
function verticalGuides({ store }: CanvasInput) {
  return store.state.snapGuides.filter((guide) => guide.axis === 'x')
}

/** Two 80 px squares side by side, the right one selected, with snapping to layers on. */
async function twoSquares() {
  const c = await openCanvas()
  const { store } = c
  store.state.snappingPreferences = { geometry: true, objects: true, pixelGrid: false }
  store.createShape('RECTANGLE', 100, 100, 80, 80)
  store.select([store.createShape('RECTANGLE', 300, 100, 80, 80)])
  return c
}

describe('snapping to layers while dragging', () => {
  test('an edge near another layer’s edge lands on it and draws a guide, which goes with the drag', async () => {
    const c = await twoSquares()

    // The moving left edge lands 10 px from the other layer's right edge: too far to snap.
    c.move(340, 140)
    c.down()
    c.glide({ x: 230, y: 140 }, 15)
    expect(position(c)).toEqual({ x: 190, y: 100 })
    expect(verticalGuides(c)).toEqual([])

    // Two pixels from it, the edge lands on it.
    c.glide({ x: 222, y: 140 }, 15)
    expect(position(c)).toEqual({ x: 180, y: 100 })
    expect(c.store.state.snapGuides).toContainEqual({
      axis: 'x',
      position: 180,
      from: 100,
      to: 180
    })

    c.up()
    expect(position(c)).toEqual({ x: 180, y: 100 })
    expect(c.store.state.snapGuides).toEqual([])
  })

  test('a centre near another layer’s centre lands on it and draws a guide', async () => {
    const c = await twoSquares()

    // The moving centre is 10 px from the other layer's centre, at x = 140: too far to snap.
    c.move(340, 140)
    c.down()
    c.glide({ x: 150, y: 140 }, 15)
    expect(position(c)).toEqual({ x: 110, y: 100 })
    expect(verticalGuides(c)).toEqual([])

    c.glide({ x: 142, y: 140 }, 15)
    expect(position(c)).toEqual({ x: 100, y: 100 })
    expect(c.store.state.snapGuides).toContainEqual({
      axis: 'x',
      position: 140,
      from: 100,
      to: 180
    })

    c.up()
    expect(position(c)).toEqual({ x: 100, y: 100 })
    expect(c.store.state.snapGuides).toEqual([])
  })
})

describe('snapping to the pixel grid while dragging', () => {
  test('the preference rounds a fractional layer’s position, and draws no guide', async () => {
    const c = await openCanvas()
    const { store } = c
    store.state.snappingPreferences = { geometry: true, objects: false, pixelGrid: false }
    store.select([store.createShape('RECTANGLE', 120.25, 100.25, 80, 80)])

    // The layer starts a quarter pixel off the grid and keeps that off the grid.
    c.drag({ x: 160, y: 140 }, { x: 166, y: 147 }, 5)
    expect(position(c)).toEqual({ x: 126.25, y: 107.25 })

    store.state.snappingPreferences.pixelGrid = true
    c.move(166, 147)
    c.down()
    c.glide({ x: 173, y: 155 }, 5)
    expect(store.state.snapGuides).toEqual([])
    c.up()
    expect(position(c)).toEqual({ x: 133, y: 115 })
  })

  test('Control bypasses snapping to layers and to the pixel grid', async () => {
    const c = await openCanvas()
    const { store } = c
    store.state.snappingPreferences = { geometry: true, objects: true, pixelGrid: true }
    store.createShape('RECTANGLE', 100, 100, 80, 80)
    store.select([store.createShape('RECTANGLE', 300, 100, 80, 80)])

    c.move(340, 140)
    c.down()
    c.hold('Control')
    c.glide({ x: 222, y: 147 }, 10)
    expect(position(c)).toEqual({ x: 182, y: 107 })
    expect(store.state.snapGuides).toEqual([])
    c.release('Control')
    c.up()
    expect(position(c)).toEqual({ x: 182, y: 107 })
  })
})
