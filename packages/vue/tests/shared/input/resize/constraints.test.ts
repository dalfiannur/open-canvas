import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'

import { applyResize, commitResizePreview } from '#vue/shared/input/resize/apply'
import { createResizeDrag } from '#vue/shared/input/resize/start'

test('dragging a frame handle applies its children constraints', () => {
  const editor = createEditor()
  try {
    const { graph } = editor
    const frame = graph.createNode('FRAME', editor.state.currentPageId, {
      x: 100,
      y: 100,
      width: 100,
      height: 100
    })
    const left = graph.createNode('RECTANGLE', frame.id, { x: 10, y: 10, width: 20, height: 20 })
    const right = graph.createNode('RECTANGLE', frame.id, {
      x: 70,
      y: 70,
      width: 20,
      height: 20,
      horizontalConstraint: 'MAX'
    })

    // The bottom-right handle, dragged 100 px to the right.
    const resize = createResizeDrag(frame, 'se', 200, 200, editor)
    applyResize(resize, 300, 200, false, editor, true)
    commitResizePreview(resize, editor)

    expect(frame.width).toBe(200)
    expect([left.x, left.width]).toEqual([10, 20])
    expect([right.x, right.width]).toEqual([170, 20])

    editor.undoAction()
    expect([frame.width, right.x]).toEqual([100, 70])
  } finally {
    editor.dispose()
  }
})
