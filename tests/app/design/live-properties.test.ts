import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import DesignPanel from '@/components/DesignPanel.vue'

import { closeCanvases, installCanvasDom, openCanvas } from '#tests/helpers/components/canvas-input'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { spinbutton } from '#tests/helpers/components/query'

// Pressing a layer finds it through the canvas renderer, which needs CanvasKit before the page.
beforeAll(installCanvasDom)
afterAll(uninstallDom)

let open: MountedComponent | undefined
afterEach(() => {
  open?.unmount()
  open = undefined
  closeCanvases()
})

/** The Design panel and the editor's input over one store, with a 320 by 120 frame at 100, 100 selected. */
async function panelWithFrame() {
  const input = await openCanvas()
  const { store } = input
  const panel = await mountInStore(DesignPanel, {}, store)
  open = panel
  store.select([store.createShape('FRAME', 100, 100, 320, 120)])
  await panel.settle()
  expect(spinbutton(panel.root, 'X Axis').getAttribute('aria-valuenow')).toBe('100')
  /** What a field of the panel shows now. */
  const shown = (name: string) => spinbutton(panel.root, name).getAttribute('aria-valuenow')
  return { panel, input, store, shown }
}

test('position fields follow movement before the pointer is released', async () => {
  const { panel, input, store, shown } = await panelWithFrame()
  input.move(250, 160)
  input.down()
  try {
    input.glide({ x: 330, y: 195 }, 4)
    await panel.settle()
    expect(shown('X Axis')).toBe('180')
    expect(shown('Y Axis')).toBe('135')
    const selected = store.selectedNode.value
    expect(selected && { x: selected.x, y: selected.y }).toEqual({ x: 180, y: 135 })

    // Following the pointer costs the panel no scan of the document.
    const { graph } = store
    const getAllNodes = graph.getAllNodes
    let reads = 0
    graph.getAllNodes = () => {
      reads++
      return getAllNodes.call(graph)
    }
    try {
      input.move(350, 205)
      await panel.settle()
      expect(shown('X Axis')).toBe('200')
      expect(shown('Y Axis')).toBe('145')
      expect(reads).toBe(0)
    } finally {
      graph.getAllNodes = getAllNodes
    }
  } finally {
    input.up()
  }
})

for (const field of [
  { name: 'X Axis', initial: 100 },
  { name: 'Width', initial: 320 }
] as const) {
  test(`${field.name} scrubbing stays a live preview until release`, async () => {
    const { panel, store, shown } = await panelWithFrame()
    const input = spinbutton(panel.root, field.name)
    const version = store.state.sceneVersion
    const pointer = (type: string, x: number) =>
      input.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          isPrimary: true,
          button: 0,
          clientX: x,
          clientY: 0
        })
      )
    pointer('pointerdown', 100)
    try {
      for (let step = 1; step <= 4; step++) pointer('pointermove', 100 + step * 5)
      await panel.settle()
      expect(shown(field.name)).toBe(String(field.initial + 20))
      expect(store.state.sceneVersion).toBe(version)
    } finally {
      pointer('pointerup', 120)
    }
    store.undoAction()
    await panel.settle()
    expect(shown(field.name)).toBe(String(field.initial))
  })
}

test('size fields follow resizing before the pointer is released', async () => {
  const { panel, input, shown } = await panelWithFrame()
  input.move(420, 220)
  input.down()
  try {
    input.glide({ x: 480, y: 260 }, 2)
    await panel.settle()
    expect(shown('Width')).toBe('380')
    expect(shown('Height')).toBe('160')
    input.move(500, 270)
    await panel.settle()
    expect(shown('Width')).toBe('400')
    expect(shown('Height')).toBe('170')
  } finally {
    input.up()
  }
})
