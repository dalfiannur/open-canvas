import { describe, expect, test } from 'bun:test'

import {
  GeometryCommand,
  geometryBlobBounds,
  isVisibleNonZeroStroke,
  strokeOverflow
} from '@open-pencil/scene-graph/geometry'
import {
  straightSegment,
  triangleAroundASplitEdge
} from '@open-pencil/test-support/junction-networks'

describe('strokeOverflow at mitered corners', () => {
  const stroke = {
    type: 'SOLID' as const,
    color: { r: 0, g: 0, b: 0, a: 1 },
    weight: 10,
    opacity: 1,
    visible: true,
    align: 'CENTER' as const
  }
  const zero = { x: 0, y: 0 }
  /** An open chevron whose apex is a 40° corner. */
  const half = Math.tan((20 * Math.PI) / 180) * 100
  const chevron = {
    vertices: [
      { x: -half, y: 100 },
      { x: 0, y: 0 },
      { x: half, y: 100 }
    ],
    segments: [
      { start: 0, end: 1, tangentStart: zero, tangentEnd: zero },
      { start: 1, end: 2, tangentStart: zero, tangentEnd: zero }
    ],
    regions: []
  }

  test('reaches the miter tip, as Figma’s render bounds do', () => {
    // Half the weight over sin(20°): 14.6.
    expect(strokeOverflow([stroke], 'NONE', chevron, { strokeJoin: 'MITER' })).toBeCloseTo(
      5 / Math.sin((20 * Math.PI) / 180),
      6
    )
  })

  test('reads a visible stroke after a hidden one the same as alone', () => {
    const hidden = { ...stroke, visible: false, weight: 40 }
    expect(strokeOverflow([hidden, stroke], 'NONE', chevron, { strokeJoin: 'ROUND' })).toBe(5)
    expect(strokeOverflow([hidden], 'NONE', chevron, { strokeJoin: 'ROUND' })).toBe(0)
  })

  test('stays at half the weight for round joins and past the miter limit', () => {
    expect(strokeOverflow([stroke], 'NONE', chevron, { strokeJoin: 'ROUND' })).toBe(5)
    expect(
      strokeOverflow([stroke], 'NONE', chevron, { strokeJoin: 'MITER', strokeMiterLimit: 2 })
    ).toBe(5)
  })

  test('reaches a miter where a vector’s regions meet at a junction', () => {
    // Two regions split triangle ABC along A→(100, 30); region strokes join AB and AC around A.
    const network = {
      vertices: [
        { x: 0, y: 30 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 100, y: 30 }
      ],
      segments: [
        { start: 0, end: 1, tangentStart: zero, tangentEnd: zero },
        { start: 1, end: 3, tangentStart: zero, tangentEnd: zero },
        { start: 3, end: 2, tangentStart: zero, tangentEnd: zero },
        { start: 2, end: 0, tangentStart: zero, tangentEnd: zero },
        { start: 0, end: 3, tangentStart: zero, tangentEnd: zero }
      ],
      regions: [
        { windingRule: 'NONZERO' as const, loops: [[0, 1, 4]] },
        { windingRule: 'NONZERO' as const, loops: [[4, 2, 3]] }
      ]
    }
    const outside = { ...stroke, weight: 20, align: 'OUTSIDE' as const }
    // The full weight over sin(θ/2), θ the 33.4° corner at A.
    expect(strokeOverflow([outside], 'NONE', network, { strokeJoin: 'MITER' })).toBeCloseTo(
      20 / Math.sin(Math.atan(0.3)),
      6
    )
  })
})

describe('strokeOverflow at a junction of regions', () => {
  const outside = {
    type: 'SOLID' as const,
    color: { r: 0, g: 0, b: 0, a: 1 },
    weight: 20,
    opacity: 1,
    visible: true,
    align: 'OUTSIDE' as const
  }
  const miterAtTheTip = 20 / Math.sin(Math.atan(30 / 100))

  test('reaches the miter of a single region whose loop turns at the junction', () => {
    expect(
      strokeOverflow([outside], 'NONE', triangleAroundASplitEdge, {
        strokeJoin: 'MITER',
        strokeMiterLimit: 4
      })
    ).toBeCloseTo(miterAtTheTip, 6)
  })

  test('reaches only the corners inside the runs an unfilled centred vector strokes', () => {
    const centred = { ...outside, align: 'CENTER' as const }
    const shape = { type: 'VECTOR', strokeJoin: 'MITER' as const, strokeMiterLimit: 4 }
    const miterAtTheTopCorner = 10 / Math.sin(Math.atan(100 / 30) / 2)
    expect(
      strokeOverflow([centred], 'NONE', triangleAroundASplitEdge, { ...shape, fills: [] })
    ).toBeCloseTo(miterAtTheTopCorner, 6)
    expect(
      strokeOverflow([centred], 'NONE', triangleAroundASplitEdge, {
        ...shape,
        fills: [{ visible: true }]
      })
    ).toBeCloseTo(miterAtTheTip / 2, 6)
  })

  test('stays at half the weight where open lines meet, as their runs take caps there', () => {
    const openY = {
      vertices: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 20 },
        { x: -50, y: -50 }
      ],
      segments: [straightSegment(0, 1), straightSegment(0, 2), straightSegment(0, 3)],
      regions: []
    }
    const centred = { ...outside, align: 'CENTER' as const }
    expect(
      strokeOverflow([centred], 'NONE', openY, { strokeJoin: 'MITER', strokeMiterLimit: 4 })
    ).toBe(10)
  })
})

describe('geometryBlobBounds', () => {
  /** Commands as a Figma blob lays them out: a byte, then each coordinate as x, y float32 pairs. */
  function blob(commands: Array<[number, ...number[]]>, trailing: number[] = []): Uint8Array {
    const size = commands.reduce((sum, [, ...coords]) => sum + 1 + coords.length * 4, 0)
    const bytes = new Uint8Array(size + trailing.length)
    const view = new DataView(bytes.buffer)
    let offset = 0
    for (const [command, ...coords] of commands) {
      bytes[offset++] = command
      for (const value of coords) {
        view.setFloat32(offset, value, true)
        offset += 4
      }
    }
    bytes.set(trailing, offset)
    return bytes
  }

  const path = blob([
    [GeometryCommand.MOVE, 0, 0],
    [GeometryCommand.LINE, 10, 5],
    [GeometryCommand.QUAD, 20, -5, 30, 2],
    [GeometryCommand.CUBIC, 31, 3, 32, 4, 33, 6],
    [GeometryCommand.CLOSE]
  ])

  test('takes in the points of every command and of every path', () => {
    expect(geometryBlobBounds([{ commandsBlob: path }])).toEqual({
      x: 0,
      y: -5,
      width: 33,
      height: 11
    })
    const other = blob([[GeometryCommand.MOVE, -4, 40]])
    expect(geometryBlobBounds([{ commandsBlob: path }, { commandsBlob: other }])).toEqual({
      x: -4,
      y: -5,
      width: 37,
      height: 45
    })
  })

  test('stops at a command cut short or unknown, keeping what it read', () => {
    const point = { x: 1, y: 2, width: 0, height: 0 }
    const cutShort = blob([[GeometryCommand.MOVE, 1, 2]], [GeometryCommand.CUBIC, 0, 0, 0, 0])
    expect(geometryBlobBounds([{ commandsBlob: cutShort }])).toEqual(point)
    const unknown = blob([
      [GeometryCommand.MOVE, 1, 2],
      [99, 500, 500]
    ])
    expect(geometryBlobBounds([{ commandsBlob: unknown }])).toEqual(point)
  })

  test('is null for no points', () => {
    expect(geometryBlobBounds([])).toBeNull()
    expect(geometryBlobBounds([{ commandsBlob: blob([[GeometryCommand.CLOSE]]) }])).toBeNull()
  })
})

test('a stroke is visible and nonzero only with a weight above 0 too', () => {
  const stroke = (weight: number, patch: { visible?: boolean; opacity?: number } = {}) => ({
    visible: true,
    opacity: 1,
    weight,
    ...patch
  })
  expect(isVisibleNonZeroStroke(stroke(1))).toBe(true)
  expect(isVisibleNonZeroStroke(stroke(0))).toBe(false)
  expect(isVisibleNonZeroStroke(stroke(-1))).toBe(false)
  expect(isVisibleNonZeroStroke(stroke(Number.NaN))).toBe(false)
  expect(isVisibleNonZeroStroke(stroke(1, { opacity: 0 }))).toBe(false)
  expect(isVisibleNonZeroStroke(stroke(1, { visible: false }))).toBe(false)
})
