import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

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

/** What a frame being drawn shows of the editor: the layer, the scene it changed, the open step. */
function probe(c: CanvasInput) {
  const { store } = c
  let committed = 0
  const stop = store.onEditorEvent('node:updated', () => {
    committed++
  })
  return {
    stop,
    sample() {
      const node = store.getSelectedNodes()[0]
      return {
        id: node?.id,
        width: node?.width,
        height: node?.height,
        version: store.state.sceneVersion,
        committed,
        interactive: store.isInteractiveEditing(),
        batching: store.undo.isBatching
      }
    }
  }
}

const START = { x: 80, y: 520 }

test('Frame-tool creation previews without committing, and is one undo step', async () => {
  const c = await openCanvas()
  const watch = probe(c)
  try {
    c.pickTool('KeyF')
    c.move(START.x, START.y)
    c.down()
    const started = watch.sample()
    expect(started.interactive).toBe(true)
    for (const delta of [60, 100, 140, 180, 220]) {
      c.move(START.x + delta, START.y + 140)
      const held = watch.sample()
      expect(held.version).toBe(started.version)
      expect(held.committed).toBe(started.committed)
    }
    c.up()
    const finished = watch.sample()
    expect(finished.interactive).toBe(false)
    expect(finished.batching).toBe(false)

    await c.store.undoAction()
    expect(c.store.graph.getNode(started.id ?? '')).toBeUndefined()
    expect(c.store.undo.canUndo).toBe(false)
    await c.store.redoAction()
    const restored = c.store.graph.getNode(started.id ?? '')
    expect({ width: restored?.width, height: restored?.height }).toEqual({
      width: finished.width,
      height: finished.height
    })
  } finally {
    watch.stop()
  }
})

test.each(['escape', 'pointer'] as const)(
  '%s cancellation discards creation without leaking a batch',
  async (cancellation) => {
    const c = await openCanvas()
    const watch = probe(c)
    try {
      c.pickTool('KeyF')
      c.move(START.x, START.y)
      c.down()
      c.move(START.x + 220, START.y + 140)
      const { id } = watch.sample()
      if (cancellation === 'escape') c.press('Escape')
      else c.cancelPointer()
      c.up()

      expect(c.store.graph.getNode(id ?? '')).toBeUndefined()
      const cancelled = watch.sample()
      expect(cancelled.interactive).toBe(false)
      expect(cancelled.batching).toBe(false)
    } finally {
      watch.stop()
    }
  }
)
