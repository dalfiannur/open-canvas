import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { ref } from 'vue'

import { createCanvasContextSelection } from '@/app/editor/canvas/context-selection'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import {
  createSectionClickScene,
  createSwatchRows
} from '#tests/helpers/canvas/section-clicks/scene'
import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { at, show } from '#tests/helpers/components/canvas-view'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

// Each case repeats a click in Figma desktop 126 on a section holding two frames.

beforeAll(installLibraryDom)
afterAll(uninstallDom)

/** The view offset the scene is shown at, at zoom 1, so canvas points are scene points plus it. */
const PAN = 50

let canvas: CanvasInput

afterEach(() => canvas.unmount())

async function setup(): Promise<EditorStore> {
  const store = createEditorStore()
  await attachCanvas(store)
  canvas = await mountCanvasInput(store)
  show(store, { zoom: 1, panX: PAN, panY: PAN })
  return store
}

const selection = () =>
  [...canvas.store.state.selectedIds].map((id) => canvas.store.graph.getNode(id)?.name)

/** The entered container's name, or null on the page. */
function entered(): string | null {
  const id = canvas.store.state.enteredContainerId
  return id ? (canvas.store.graph.getNode(id)?.name ?? null) : null
}

describe('a section with two frames', () => {
  test('a click on a section’s empty area selects it, a drag there marquee-selects inside it', async () => {
    const store = await setup()
    createSectionClickScene(store.graph, store.state.currentPageId)

    canvas.click(750, 450)
    expect(selection()).toEqual(['Section'])
    store.clearSelection()
    canvas.drag({ x: 80, y: 100 }, { x: 550, y: 300 })
    expect(selection()).toEqual(['Empty', 'Full'])
  })

  test('a right-click selects the frame or section whose empty area is under it', async () => {
    const store = await setup()
    createSectionClickScene(store.graph, store.state.currentPageId)
    const { selectAtContextPoint } = createCanvasContextSelection(
      ref(canvas.canvas),
      store,
      () => null
    )

    for (const [x, y, name] of [
      [450, 180, 'Full'],
      [150, 155, 'Empty'],
      [700, 400, 'Section']
    ] as const) {
      store.clearSelection()
      selectAtContextPoint(
        new MouseEvent('contextmenu', { clientX: PAN + x, clientY: PAN + y, button: 2 })
      )
      expect(selection()).toEqual([name])
      canvas.press('Escape')
    }
  })
})

describe('sections of swatch rows', () => {
  test('a swatch reached by double-clicks, then clicks on other rows and sections, as in Figma', async () => {
    const store = await setup()
    const ids = createSwatchRows(store.graph, store.state.currentPageId)
    const swatch = at(store, ids.lightSwatch, 60, 30)
    const other = at(store, ids.lightRowTwoSwatch, 60, 30)
    const dark = at(store, ids.darkSwatch, 60, 30)

    // A click from nothing selects the row, the direct child of the section's top-level frame.
    canvas.click(swatch.x, swatch.y)
    expect(selection()).toEqual(['Light Row 1'])
    canvas.dblclick(swatch.x, swatch.y)
    expect(selection()).toEqual(['Card 2'])
    canvas.dblclick(swatch.x, swatch.y)
    expect(selection()).toEqual(['Light Row 1 Card 2'])
    expect(entered()).toBe('Card 2')

    // A swatch in another row selects that row, however deep the selection was.
    canvas.click(other.x, other.y)
    expect(selection()).toEqual(['Light Row 2'])
    expect(entered()).toBeNull()
    // A swatch in another section selects its row.
    canvas.click(dark.x, dark.y)
    expect(selection()).toEqual(['Dark Row 2'])
    canvas.dblclick(dark.x, dark.y)
    canvas.dblclick(dark.x, dark.y)
    expect(selection()).toEqual(['Dark Row 2 Card 1'])

    // The page between the sections deselects and leaves every entered container.
    canvas.click(swatch.x, 330)
    expect(selection()).toEqual([])
    expect(entered()).toBeNull()
  })

  test('a section’s empty area deselects a selection and is selected only from nothing', async () => {
    const store = await setup()
    const ids = createSwatchRows(store.graph, store.state.currentPageId)
    const swatch = at(store, ids.lightSwatch, 60, 30)
    canvas.click(swatch.x, swatch.y)
    canvas.dblclick(swatch.x, swatch.y)
    expect(selection()).toEqual(['Card 2'])

    // The section's padding below its rows.
    canvas.click(70, 300)
    expect(selection()).toEqual([])
    canvas.click(70, 300)
    expect(selection()).toEqual(['Light'])
  })
})
