import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { scrubNumberField } from '#tests/helpers/components/auto-layout'
import {
  closeCanvases,
  installCanvasDom,
  openCanvas,
  type CanvasInput
} from '#tests/helpers/components/canvas-input'
import { enterNumberField } from '#tests/helpers/components/interact'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { propertyField } from '#tests/helpers/components/query'

beforeAll(installCanvasDom)
afterAll(uninstallDom)

let panel: MountedComponent | undefined
afterEach(() => {
  panel?.unmount()
  panel = undefined
  closeCanvases()
})

/** A canvas with the Design panel beside it over the same document, as the editor shows them. */
async function openWithPanel(): Promise<CanvasInput> {
  const c = await openCanvas()
  panel = await mountInStore(DesignPanel, {}, c.store)
  return c
}

function layer(c: CanvasInput, id: string) {
  return expectDefined(c.store.graph.getNode(id), 'layer')
}

function selected(c: CanvasInput) {
  const [id] = c.store.state.selectedIds
  return layer(c, expectDefined(id, 'selected layer id'))
}

/** Where the bottom-right handle of the one selected, upright layer shows on the canvas. */
function selectedCorner(c: CanvasInput) {
  const node = selected(c)
  const position = c.store.graph.getAbsolutePosition(node.id)
  const { zoom, panX, panY } = c.store.state
  return { x: (position.x + node.width) * zoom + panX, y: (position.y + node.height) * zoom + panY }
}

function scaleField() {
  return panel ? panel.root.querySelector('[data-property="scale"]') : null
}

async function pickScaleTool(c: CanvasInput) {
  c.pickTool('KeyK')
  await panel?.settle()
}

describe('the Scale tool on the canvas', () => {
  test('K scales text and its stroke from a corner handle', async () => {
    const c = await openWithPanel()
    const id = c.store.graph.createNode('TEXT', c.store.state.currentPageId, {
      x: 100,
      y: 100,
      width: 120,
      height: 40,
      text: 'Scale',
      fontSize: 20,
      strokeWeight: 2
    }).id
    c.store.select([id])
    await panel?.settle()
    expect(scaleField()).toBeNull()

    // The Scale section, and its factor, show only while the Scale tool is picked.
    await pickScaleTool(c)
    expect(scaleField()).not.toBeNull()

    const handle = selectedCorner(c)
    c.drag(handle, { x: handle.x + 120, y: handle.y + 40 })

    const scaled = layer(c, id)
    expect({ width: scaled.width, height: scaled.height }).toEqual({ width: 240, height: 80 })
    expect(scaled.fontSize).toBe(40)
    expect(scaled.strokeWeight).toBe(4)

    c.pickTool('KeyV')
    await panel?.settle()
    expect(scaleField()).toBeNull()

    c.pressMod('KeyZ')
    expect(layer(c, id).fontSize).toBe(20)
    expect(layer(c, id).strokeWeight).toBe(2)
  })

  test('scales a card and the text and stroke inside it', async () => {
    const c = await openCanvas()
    const { store } = c
    const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
      x: 100,
      y: 100,
      width: 200,
      height: 100
    })
    const text = store.graph.createNode('TEXT', frame.id, {
      x: 20,
      y: 20,
      width: 120,
      height: 40,
      text: 'Card',
      fontSize: 20
    })
    const rect = store.graph.createNode('RECTANGLE', frame.id, {
      x: 20,
      y: 70,
      width: 100,
      height: 20,
      strokeWeight: 2
    })
    store.select([frame.id])
    c.pickTool('KeyK')

    const handle = selectedCorner(c)
    c.drag(handle, { x: handle.x + 200, y: handle.y + 100 })

    expect({ width: layer(c, frame.id).width, height: layer(c, frame.id).height }).toEqual({
      width: 400,
      height: 200
    })
    expect(layer(c, text.id).fontSize).toBe(40)
    expect(layer(c, rect.id).strokeWeight).toBe(4)
  })

  test('Escape abandons a Scale drag and the release changes nothing', async () => {
    const c = await openCanvas()
    c.draw('KeyR', 200, 200, 100, 50)
    c.click(250, 225)
    const { id, x, y, width, height } = selected(c)
    c.pickTool('KeyK')

    const handle = selectedCorner(c)
    c.move(handle.x, handle.y)
    c.down()
    c.glide({ x: handle.x + 100, y: handle.y + 50 }, 10)
    c.press('Escape')
    c.up()

    const after = layer(c, id)
    expect({ x: after.x, y: after.y, width: after.width, height: after.height }).toEqual({
      x,
      y,
      width,
      height
    })
  })
})

describe('the Scale panel', () => {
  test('scales about the anchor and hands back to Move', async () => {
    const c = await openWithPanel()
    c.draw('KeyR', 200, 200, 100, 50)
    c.click(250, 225)
    const before = { ...selected(c) }
    await pickScaleTool(c)

    if (!panel) throw new Error('Expected the Design panel')
    await enterNumberField(panel, propertyField(panel.root, 'scale'), '2')

    // The anchor starts at the center, so the box grows around it, as in Figma.
    const scaled = selected(c)
    expect({ width: scaled.width, height: scaled.height }).toEqual({ width: 200, height: 100 })
    expect({ x: scaled.x, y: scaled.y }).toEqual({ x: before.x - 50, y: before.y - 25 })
    expect(c.store.state.activeTool).toBe('SELECT')
    expect(scaleField()).toBeNull()
  })

  test('scrubbing the Scale factor scales the selection and stays in the tool', async () => {
    const c = await openWithPanel()
    c.draw('KeyR', 200, 200, 100, 50)
    c.click(250, 225)
    const before = { ...selected(c) }
    await pickScaleTool(c)

    if (!panel) throw new Error('Expected the Design panel')
    await scrubNumberField(panel, propertyField(panel.root, 'scale'), 40)

    const scaled = selected(c)
    expect(scaled.width).toBeGreaterThan(before.width)
    expect(scaled.width / scaled.height).toBeCloseTo(before.width / before.height)
    expect(c.store.state.activeTool).toBe('SCALE')
    expect(scaleField()).not.toBeNull()
  })
})
