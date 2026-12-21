import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { ROTATION_HANDLE_DISTANCE } from '@open-pencil/core/constants'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'
import { applyFixtureTransform, nestedGeometryData } from '@open-pencil/test-support/geometry'

import { closeCanvases, installCanvasDom, openCanvas } from '#tests/helpers/components/canvas-input'
import { uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installCanvasDom)
afterAll(uninstallDom)
afterEach(closeCanvases)

describe('rotating a frame inside a turned section', () => {
  for (const flipX of [false, true]) {
    for (const flipY of [false, true]) {
      test(`nested rotation and cancellation (flipX=${flipX}, flipY=${flipY})`, async () => {
        const data = nestedGeometryData(flipX, flipY)
        const c = await openCanvas()
        const { store } = c
        const s = data.section
        const sectionId = store.createShape('SECTION', s.x, s.y, s.width, s.height)
        store.updateNode(sectionId, s)
        const frame = store.graph.createNode('FRAME', sectionId, {
          ...data.frame,
          fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
        })
        store.graph.createNode('RECTANGLE', frame.id, {
          name: 'Asymmetric content',
          x: 15,
          y: 14,
          width: 70,
          height: 30,
          cornerRadius: 6
        })
        store.select([frame.id])

        const { zoom, panX, panY } = store.state
        const world = (point: Vector) =>
          applyFixtureTransform(data.section, applyFixtureTransform(data.frame, point))
        const screen = (point: Vector) => ({ x: panX + point.x * zoom, y: panY + point.y * zoom })
        const center = world({ x: data.frame.width / 2, y: data.frame.height / 2 })
        const stalkOffset = ROTATION_HANDLE_DISTANCE / zoom
        const reflectedY = data.section.flipY !== data.frame.flipY
        const start = world({
          x: data.frame.width / 2,
          y: reflectedY ? data.frame.height + stalkOffset : -stalkOffset
        })
        const radians = Math.PI / 6
        const dx = start.x - center.x
        const dy = start.y - center.y
        const end = {
          x: center.x + dx * Math.cos(radians) - dy * Math.sin(radians),
          y: center.y + dx * Math.sin(radians) + dy * Math.cos(radians)
        }
        const rotation = () => store.graph.getNode(frame.id)?.rotation

        c.move(screen(start).x, screen(start).y)
        c.down()
        c.glide(screen(end), 8)
        expect(rotation()).toBe(data.frame.rotation)
        const preview = expectDefined(store.state.rotationPreview, 'held rotation')
        expect(preview.nodeId).toBe(frame.id)
        expect(Math.sign(preview.angle - data.frame.rotation)).toBe(flipX === flipY ? 1 : -1)

        c.press('Escape')
        expect(store.state.rotationPreview).toBeNull()
        expect([...store.state.selectedIds]).toEqual([frame.id])
        c.up()

        c.move(screen(start).x, screen(start).y)
        c.down()
        c.glide(screen(end), 8)
        const committedAngle = expectDefined(store.state.rotationPreview?.angle, 'preview angle')
        c.up()
        expect(rotation()).toBe(committedAngle)

        await store.undoAction()
        expect(rotation()).toBe(data.frame.rotation)
        await store.redoAction()
        expect(rotation()).toBe(committedAngle)
      })
    }
  }
})
