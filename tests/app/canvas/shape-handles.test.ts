import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import type { SceneNode } from '@open-pencil/scene-graph'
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

// Figma desktop: a selected rectangle under the pointer shows a handle inside each corner.
// Dragging one sets the radius whose arc centre is under the pointer, on every corner while they
// are equal and on that corner alone while they differ; Alt swaps the two.

type CornerProps = Partial<
  Pick<
    SceneNode,
    | 'independentCorners'
    | 'topLeftRadius'
    | 'topRightRadius'
    | 'bottomRightRadius'
    | 'bottomLeftRadius'
    | 'pointCount'
    | 'starInnerRadius'
    | 'arcData'
  >
>

/**
 * Shows a selected shape at 100% with its top-left 100 px into the canvas: a 160 × 232 rectangle,
 * or a 160 × 160 polygon, star or ellipse.
 */
async function show(
  props: CornerProps = {},
  type: 'RECTANGLE' | 'POLYGON' | 'STAR' | 'ELLIPSE' = 'RECTANGLE'
) {
  const c = await openCanvas()
  const { store } = c
  const node = store.graph.createNode(type, store.state.currentPageId, {
    name: 'Card',
    x: 0,
    y: 0,
    width: 160,
    height: type === 'RECTANGLE' ? 232 : 160,
    fills: [{ type: 'SOLID', visible: true, opacity: 1, color: { r: 0.8, g: 0.6, b: 0.6, a: 1 } }],
    ...props
  })
  store.select([node.id])
  store.state.zoom = 1
  store.state.panX = 100
  store.state.panY = 100
  return { c, id: node.id }
}

/** Canvas coordinates of a point in the shape's own pixels. */
function point(x: number, y: number) {
  return { x: 100 + x, y: 100 + y }
}

/** Top-left, top-right, bottom-right, and bottom-left radii as drawn. */
function radii(c: CanvasInput, id: string) {
  const node = expectDefined(c.store.graph.getNode(id), 'shape')
  const { cornerRadius: radius } = node
  return node.independentCorners
    ? [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius]
    : [radius, radius, radius, radius]
}

/** An ellipse's start and end in whole degrees and its inner ratio, or null for a whole one. */
function arc(c: CanvasInput, id: string) {
  const data = c.store.graph.getNode(id)?.arcData
  if (!data) return null
  const degrees = (angle: number) => Math.round((angle * 180) / Math.PI)
  return {
    start: degrees(data.startingAngle),
    end: degrees(data.endingAngle),
    ratio: Math.round(data.innerRadius * 1000) / 1000
  }
}

/** Drags with `modifier` held from before the press until after the release. */
function dragWith(c: CanvasInput, modifier: 'Alt' | 'Shift' | undefined, from: Vector, to: Vector) {
  if (modifier) c.hold(modifier)
  c.drag(from, to)
  if (modifier) c.release(modifier)
}

/** Drags the top-left handle, which sits `inset` px inside the corner, to (at, at) of the shape. */
function dragTopLeft(c: CanvasInput, inset: number, at: number, modifier?: 'Alt' | 'Shift') {
  dragWith(c, modifier, point(inset, inset), point(at, at))
}

describe('rectangle corner handles', () => {
  test('dragging a handle rounds every corner, in one undo step', async () => {
    const { c, id } = await show()
    dragTopLeft(c, 12, 40)
    expect(radii(c, id)).toEqual([40, 40, 40, 40])

    c.pressMod('KeyZ')
    expect(radii(c, id)).toEqual([0, 0, 0, 0])
  })

  test('Alt rounds only the dragged corner, and Shift rounds to tens', async () => {
    const { c, id } = await show()
    dragTopLeft(c, 12, 40, 'Alt')
    expect(radii(c, id)).toEqual([40, 0, 0, 0])

    dragTopLeft(c, 40, 33, 'Shift')
    expect(radii(c, id)).toEqual([30, 0, 0, 0])
  })

  test('differing corners drag alone, and Alt sets them all', async () => {
    const { c, id } = await show({
      independentCorners: true,
      topLeftRadius: 0,
      topRightRadius: 40,
      bottomRightRadius: 0,
      bottomLeftRadius: 20
    })
    dragTopLeft(c, 12, 24)
    expect(radii(c, id)).toEqual([24, 40, 0, 20])

    dragTopLeft(c, 24, 50, 'Alt')
    expect(radii(c, id)).toEqual([50, 50, 50, 50])
  })
})

// Figma desktop: a polygon or star has one handle, below its top point, and its corners share
// the radius the handle sets, up to what fits along its edges.
describe('polygon and star handles', () => {
  test('a polygon rounds every corner from the handle below its top point', async () => {
    const { c, id } = await show({ pointCount: 3 }, 'POLYGON')
    const from = point(80, 18)
    const to = point(80, 48)
    c.drag(from, to)
    expect(radii(c, id)).toEqual([24, 24, 24, 24])

    c.drag(to, point(80, 400))
    expect(radii(c, id)[0]).toBeCloseTo(40, 6)
  })

  // Figma desktop: a star's next outer point sets its point count from the angle around its
  // centre, and its first inner point its inner ratio from the distance to the centre.
  test('a star changes its point count and ratio from the handles on its points', async () => {
    const { c, id } = await show({ pointCount: 5, starInnerRadius: 0.38 }, 'STAR')
    const angle = (degrees: number, distance: number) =>
      point(
        80 + distance * Math.sin((degrees * Math.PI) / 180),
        80 - distance * Math.cos((degrees * Math.PI) / 180)
      )
    c.drag(angle(72, 80), angle(30, 80))
    expect(c.store.graph.getNode(id)?.pointCount).toBe(12)

    c.drag(angle(15, 80 * 0.38), angle(15, 40))
    expect(c.store.graph.getNode(id)?.starInnerRadius).toBe(0.5)
  })
})

/** Canvas coordinates of a point at an angle, clockwise from three o'clock, and a distance from
 * the centre of the 160 × 160 ellipse. */
function aroundEllipse(degrees: number, distance: number) {
  return point(
    80 + distance * Math.cos((degrees * Math.PI) / 180),
    80 + distance * Math.sin((degrees * Math.PI) / 180)
  )
}

describe('ellipse and arc handles', () => {
  // Figma desktop: a whole ellipse's one handle, 10 px inside its edge at the start, cuts out
  // the slice it is dragged across, in one undo step.
  test('dragging a whole ellipse’s handle cuts out the slice it crosses', async () => {
    const { c, id } = await show({}, 'ELLIPSE')
    c.drag(aroundEllipse(0, 70), aroundEllipse(90, 70))
    expect(arc(c, id)).toEqual({ start: 0, end: -270, ratio: 0 })

    c.pressMod('KeyZ')
    expect(arc(c, id)).toBeNull()
  })

  // Figma desktop: an arc's start handle, halfway across its edge, turns the arc and keeps its
  // sweep, Shift rounding to 15°; its ratio handle sets the hole from the distance to the
  // centre, Shift rounding to tenths.
  test('an arc turns from its start handle and opens a hole from its ratio handle', async () => {
    const { c, id } = await show(
      { arcData: { startingAngle: 0, endingAngle: Math.PI * 1.5, innerRadius: 0 } },
      'ELLIPSE'
    )
    dragWith(c, 'Shift', aroundEllipse(0, 40), aroundEllipse(50, 40))
    expect(arc(c, id)).toEqual({ start: 45, end: 315, ratio: 0 })

    dragWith(c, 'Shift', aroundEllipse(0, 0), aroundEllipse(180, 43))
    expect(arc(c, id)).toEqual({ start: 45, end: 315, ratio: 0.5 })
  })
})
