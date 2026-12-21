import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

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

function selectedPlace(c: CanvasInput) {
  const [id] = c.store.state.selectedIds
  const node = expectDefined(id ? c.store.graph.getNode(id) : undefined, 'selected layer')
  return { x: node.x, y: node.y, undo: c.store.undo.undoLabel }
}

// A host refuses the gesture in progress with `cancelGesture()`: the canvas undoes the drag as
// Escape does, and the release that follows changes nothing.
test('a move the host cancels mid-drag goes back and leaves no new step', async () => {
  const c = await openCanvas()
  c.draw('KeyR', 100, 100, 120, 80)
  c.pickTool('KeyV')
  const before = selectedPlace(c)

  c.move(160, 140)
  c.down()
  c.glide({ x: 200, y: 170 }, 5)
  expect(selectedPlace(c).x).not.toBe(before.x)
  c.store.cancelGesture()
  c.glide({ x: 240, y: 200 }, 5)
  c.up()

  expect(selectedPlace(c)).toEqual(before)
})
