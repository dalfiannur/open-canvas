import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import { show, at } from '#tests/helpers/components/canvas-view'
import { typeIntoInput } from '#tests/helpers/components/interact'
import {
  clickLayer,
  dblclickLayer,
  layerNames,
  layerRow,
  layerRows,
  mountLayers,
  renameInput,
  settleLayers,
  sizeLayersViewport
} from '#tests/helpers/components/layers'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'

let restoreViewport: () => void
beforeAll(() => {
  installDom()
  restoreViewport = sizeLayersViewport()
})
afterAll(async () => {
  restoreViewport()
  await uninstallDom()
})

const NUMBERED_GROUP = /^Group \d+$/

const CHAPTERS = [
  '1 · Hello',
  '2 · Draw',
  '3 · Layout',
  '4 · Style',
  '5 · Type',
  '6 · Share',
  '7 · Build',
  '8 · Yours'
]

/**
 * A document shaped like the demo tour, which Cloud serves and a unit test cannot fetch: a page
 * of chapter sections side by side, each holding a Hero frame with a layer in it.
 */
function tourStore(): { store: EditorStore; hero: string } {
  const store = createEditorStore()
  const pageId = store.state.currentPageId
  let hero = ''
  CHAPTERS.forEach((name, index) => {
    const section = store.graph.createNode('SECTION', pageId, {
      name,
      x: index * 520,
      y: 0,
      width: 480,
      height: 360
    })
    const frame = store.graph.createNode('FRAME', section.id, {
      name: 'Hero',
      x: 40,
      y: 40,
      width: 400,
      height: 200
    })
    store.graph.createNode('RECTANGLE', frame.id, {
      name: 'Card',
      x: 20,
      y: 20,
      width: 100,
      height: 100
    })
    if (index === 0) hero = frame.id
  })
  show(store, { zoom: 1, panX: 0, panY: 0 })
  return { store, hero }
}

let panel: MountedComponent | undefined
let input: CanvasInput | undefined
afterEach(() => {
  input?.unmount()
  panel?.unmount()
  input = undefined
  panel = undefined
})

/** The tour with the layers panel and the canvas input's pointer and keys over the same document. */
async function openTour() {
  const { store, hero } = tourStore()
  const layers = await mountLayers(store)
  const editor = await mountCanvasInput(store)
  panel = layers
  input = editor
  await settleLayers(layers)
  return { store, hero, layers, editor }
}

/** Draws a rectangle with the keyboard's tool and the mouse, from `x`, `y` over `width`, `height`. */
async function drawRect(
  { layers, editor }: { layers: MountedComponent; editor: CanvasInput },
  x: number,
  y: number,
  width: number,
  height: number
) {
  editor.draw('KeyR', x, y, width, height)
  await settleLayers(layers)
}

/** The names of the page's top-level layers and the kinds they are, front-most last. */
function pageLayers(store: EditorStore) {
  return store.graph.getChildren(store.state.currentPageId).map((node) => ({
    name: node.name,
    type: node.type
  }))
}

describe('layers panel on the tour', () => {
  test('demo layers visible in panel', async () => {
    const { store, layers } = await openTour()

    const names = layerNames(layers.root)
    const sections = pageLayers(store).map((child) => child.name)
    expect(sections.length).toBeGreaterThan(0)
    for (const name of sections) expect(names).toContain(name)
  })

  test('clicking a node inside a frame does not reparent it', async () => {
    const { store, hero, layers, editor } = await openTour()
    const nested = expectDefined(store.graph.getNode(hero), 'Hero')
    const parentId = nested.parentId
    const rootId = expectDefined(parentId, 'Hero parent')
    const { x, y } = at(store, hero, nested.width / 2, nested.height / 2)

    // Click inside the nested frame hierarchy.
    editor.click(x, y)
    await settleLayers(layers)

    // The clicked node and its section must keep their place in the hierarchy.
    expect(store.graph.getNode(hero)?.parentId).toBe(parentId)
    expect(store.graph.getNode(rootId)?.parentId).toBe(store.state.currentPageId)
  })

  test('creating a shape updates layers', async () => {
    const tour = await openTour()
    const { store, layers } = tour

    // Drawing inside a frame of the tour also expands that frame, so the new layer's own row is
    // what appears, not one row more.
    await drawRect(tour, 250, 150, 50, 50)
    const [id] = store.state.selectedIds
    const row = expectDefined(layerRow(layers.root, id), 'new layer row')
    expect(layers.root.querySelectorAll(`[data-node-id="${id}"]`)).toHaveLength(1)
    expect(row.textContent).toContain('Rectangle')

    tour.editor.pressMod('KeyZ')
    await settleLayers(layers)
    expect(layerRow(layers.root, id)).toBeUndefined()
  })

  test('Shift+A wraps selection in auto-layout frame', async () => {
    const tour = await openTour()
    const { store, layers, editor } = tour
    // Two loose rectangles, below the chapters.
    await drawRect(tour, 700, 600, 60, 60)
    await drawRect(tour, 800, 600, 60, 60)
    editor.pressMod('KeyA')
    expect(store.state.selectedIds.size).toBeGreaterThanOrEqual(2)

    const before = layerNames(layers.root)

    editor.press('KeyA', { shiftKey: true })
    await settleLayers(layers)

    const autoFrame = pageLayers(store).find((c) => c.name === 'Frame' && c.type === 'FRAME')
    expect(autoFrame).toBeTruthy()

    const after = layerNames(layers.root)
    expect(after).not.toEqual(before)
    expect(after).toContain('Frame')
  })

  test('grouping updates layers', async () => {
    const tour = await openTour()
    const { store, layers, editor } = tour
    await drawRect(tour, 700, 600, 60, 60)
    await drawRect(tour, 800, 600, 60, 60)
    editor.pressMod('KeyA')

    editor.pressMod('KeyG')
    await settleLayers(layers)

    // The canvas numbers a group past the highest "Group" number on the page, as Figma does.
    const group = pageLayers(store).find((c) => NUMBERED_GROUP.test(c.name) && c.type === 'GROUP')
    expect(group).toBeTruthy()

    expect(layerNames(layers.root).some((name) => NUMBERED_GROUP.test(name))).toBe(true)
  })

  test('ungrouping updates layers', async () => {
    const tour = await openTour()
    const { layers, editor } = tour
    await drawRect(tour, 700, 600, 60, 60)
    await drawRect(tour, 800, 600, 60, 60)
    editor.pressMod('KeyA')
    editor.pressMod('KeyG')
    await settleLayers(layers)
    expect(layerNames(layers.root).some((name) => NUMBERED_GROUP.test(name))).toBe(true)

    editor.pressMod('KeyG', { shiftKey: true })
    await settleLayers(layers)

    const names = layerNames(layers.root)
    expect(names.some((name) => NUMBERED_GROUP.test(name))).toBe(false)
    expect(names.some((name) => /^Rectangle \d+$/.test(name))).toBe(true)
  })
})

describe('renaming a layer in the panel', () => {
  /** Draws a rectangle below the chapters and returns its id, selected. */
  async function drawnRect() {
    const tour = await openTour()
    await drawRect(tour, 900, 600, 50, 50)
    const [id] = tour.store.state.selectedIds
    return { ...tour, id }
  }

  test('double-click layer to rename', async () => {
    const { layers, id } = await drawnRect()

    await dblclickLayer(layers, expectDefined(layerRow(layers.root, id), 'row'))

    const field = expectDefined(renameInput(layers.root), 'rename input')
    typeIntoInput(field, 'Renamed Layer')
    field.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true })
    )
    await settleLayers(layers)

    expect(layerNames(layers.root)).toContain('Renamed Layer')
  })

  test('clearing a layer name keeps the name it had', async () => {
    const { store, layers, id } = await drawnRect()
    const drawn = store.graph.getNode(id)?.name ?? ''
    const countBefore = layerRows(layers.root).length

    await dblclickLayer(layers, expectDefined(layerRow(layers.root, id), 'row'))
    const field = expectDefined(renameInput(layers.root), 'rename input')
    typeIntoInput(field, '')
    field.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true })
    )
    await settleLayers(layers)

    expect(layerRows(layers.root)).toHaveLength(countBefore)
    expect(drawn).toMatch(/^Rectangle \d+$/)
    expect(layerNames(layers.root)).toContain(drawn)
  })

  test('double-click does not toggle tree expand', async () => {
    const { layers } = await openTour()
    const rowCountBefore = layerRows(layers.root).length

    const containerRow = expectDefined(
      layerRows(layers.root).find((row) => row.textContent.includes('8 · Yours')),
      'container row'
    )
    // Neither the click that selects the row nor the double-click that follows opens it.
    await clickLayer(layers, containerRow)
    expect(layerRows(layers.root)).toHaveLength(rowCountBefore)
    await dblclickLayer(layers, containerRow)

    const field = expectDefined(renameInput(layers.root), 'rename input')
    field.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: 'Escape',
        key: 'Escape',
        bubbles: true,
        cancelable: true
      })
    )
    await settleLayers(layers)

    expect(layerRows(layers.root)).toHaveLength(rowCountBefore)
  })
})
