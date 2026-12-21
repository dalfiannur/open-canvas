import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { show } from '#tests/helpers/components/canvas-view'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: CanvasInput

afterEach(() => canvas.unmount())

// Figma desktop 126: in vector edit mode the region under the pointer is hatched with 45° lines,
// and so is a picked one. The hatch is drawn by the canvas; the picked and hovered regions are
// the editor's state.
test('vector edit mode picks the clicked region and hovers the one under the pointer', async () => {
  const store = createEditorStore()
  await attachCanvas(store)
  canvas = await mountCanvasInput(store)
  show(store, { zoom: 1, panX: 0, panY: 0 })
  const line = (start: number, end: number) => ({
    start,
    end,
    tangentStart: { x: 0, y: 0 },
    tangentEnd: { x: 0, y: 0 }
  })
  const vector = store.graph.createNode('VECTOR', store.state.currentPageId, {
    name: 'Two rooms',
    x: 100,
    y: 80,
    width: 260,
    height: 200,
    fills: [
      { type: 'SOLID', color: { r: 0.64, g: 0.74, b: 0.97, a: 1 }, opacity: 1, visible: true }
    ],
    vectorNetwork: {
      vertices: [
        { x: 0, y: 0 },
        { x: 130, y: 0 },
        { x: 260, y: 0 },
        { x: 260, y: 200 },
        { x: 130, y: 200 },
        { x: 0, y: 200 }
      ],
      segments: [
        line(0, 1),
        line(1, 4),
        line(4, 5),
        line(5, 0),
        line(1, 2),
        line(2, 3),
        line(3, 4)
      ],
      regions: [
        { windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] },
        { windingRule: 'NONZERO', loops: [[4, 5, 6, 1]] }
      ]
    }
  })
  store.enterNodeEditMode(vector.id)

  // Pick the left room, then hover the right one.
  canvas.click(165, 180)
  canvas.move(295, 180)

  const edit = store.getNodeEditState()
  expect({
    picked: [...(edit?.selectedRegions ?? [])],
    hovered: edit?.hoveredRegion ?? null
  }).toEqual({ picked: [0], hovered: 1 })
})
