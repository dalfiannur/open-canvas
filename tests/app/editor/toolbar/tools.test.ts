import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'
import {
  toolbarFlyoutItemTestId,
  toolbarFlyoutTestId,
  toolbarToolTestId
} from '@open-pencil/vue/testing'

import EditorToolbar from '@/components/toolbar/EditorToolbar.vue'

import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import { openPopup, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { byTestId } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import {
  closeToolCanvases,
  openToolCanvas,
  type ToolCanvas
} from '#tests/helpers/components/tool-canvas'

beforeAll(installCanvasDom)
afterAll(uninstallDom)
afterEach(closeToolCanvases)

/** A canvas with the toolbar beside it, as the editor lays them out. */
function openToolbar() {
  return openToolCanvas(undefined, EditorToolbar)
}

const flyout = (tool: string) => byTestId(toolbarFlyoutTestId(tool))
const item = (tool: string) => byTestId(toolbarFlyoutItemTestId(tool))
const toolButton = (tool: string) => byTestId(toolbarToolTestId(tool))

async function openFlyout(c: ToolCanvas, tool: string) {
  await openPopup(c, flyout(tool))
}

/** Picks the flyout entry `sub` of the flyout of `tool`, as a click on its menu item does. */
async function chooseFlyoutItem(c: ToolCanvas, tool: string, sub: string) {
  await openFlyout(c, tool)
  pressMouse(item(sub))
  await settleFully(c)
}

const pageLayers = (c: ToolCanvas) => c.store.graph.getChildren(c.store.state.currentPageId)

/** Marks of an entry of an open flyout: whether it is the one the toolbar shows, and its tick. */
function flyoutEntry(tool: string) {
  const entry = item(tool)
  return {
    active: entry.getAttribute('data-active') === 'true',
    checked: entry.getAttribute('aria-checked'),
    role: entry.getAttribute('role'),
    ticks: entry.querySelectorAll('[data-slot="flyout-item-indicator"] [data-state="checked"]')
      .length
  }
}

describe('the shapes flyout', () => {
  test('opens on the active shape and marks the others unchecked', async () => {
    const c = await openToolbar()

    await openFlyout(c, 'RECTANGLE')

    expect(item('POLYGON')).toBeTruthy()
    expect(flyoutEntry('RECTANGLE')).toEqual({
      active: true,
      checked: 'true',
      role: 'menuitemradio',
      ticks: 1
    })
    expect(flyoutEntry('POLYGON')).toMatchObject({ active: false, checked: 'false' })
  })

  test('picking Polygon arms it and the next drag draws a POLYGON', async () => {
    const c = await openToolbar()

    await chooseFlyoutItem(c, 'RECTANGLE', 'POLYGON')

    expect(toolButton('POLYGON').getAttribute('aria-pressed')).toBe('true')
    c.dragBetween({ x: 200, y: 100 }, { x: 300, y: 200 })
    expect(pageLayers(c).some((node) => node.type === 'POLYGON')).toBe(true)
  })

  test('picking Star arms it and the next drag draws a STAR', async () => {
    const c = await openToolbar()

    await chooseFlyoutItem(c, 'RECTANGLE', 'STAR')

    c.dragBetween({ x: 50, y: 50 }, { x: 150, y: 150 })
    expect(pageLayers(c).some((node) => node.type === 'STAR')).toBe(true)
  })

  test('remembers its pick independently of the active tool', async () => {
    const c = await openToolbar()
    await chooseFlyoutItem(c, 'RECTANGLE', 'STAR')

    c.pickTool('KeyF')
    await settleFully(c)
    expect(toolButton('STAR').getAttribute('aria-pressed')).toBe('false')

    await openFlyout(c, 'RECTANGLE')
    expect(flyoutEntry('STAR')).toMatchObject({ active: true, checked: 'true', ticks: 1 })
    expect(flyoutEntry('RECTANGLE')).toMatchObject({ active: false, checked: 'false' })

    // Pointing at another entry highlights it without moving the mark.
    const rectangle = item('RECTANGLE')
    rectangle.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', pointerId: 1 })
    )
    await settleFully(c)
    expect(rectangle.hasAttribute('data-highlighted')).toBe(true)
    expect(flyoutEntry('STAR').active).toBe(true)
  })
})

describe('the frame flyout', () => {
  test('lists Frame and Section, with the shown tool marked', async () => {
    const c = await openToolbar()
    c.pickTool('KeyF')
    await settleFully(c)
    const options = flyout('FRAME')

    expect(toolButton('FRAME').getAttribute('aria-pressed')).toBe('true')
    expect(options.hasAttribute('data-active')).toBe(false)
    expect(options.getAttribute('data-state')).toBe('closed')

    await openPopup(c, options)
    expect(options.getAttribute('data-state')).toBe('open')
    expect(options.hasAttribute('data-active')).toBe(false)
    expect(flyoutEntry('FRAME')).toMatchObject({ active: true, ticks: 1 })
    expect(flyoutEntry('SECTION')).toMatchObject({ active: false, ticks: 0 })

    const section = item('SECTION')
    section.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', pointerId: 1 })
    )
    await settleFully(c)
    expect(section.hasAttribute('data-highlighted')).toBe(true)
    expect(flyoutEntry('FRAME').active).toBe(true)
  })
})

describe('the pen', () => {
  /** Where a path's points go, in canvas pixels; the toolbar arms the pen as its button is pressed. */
  async function armPen() {
    const c = await openToolbar()
    pressMouse(toolButton('PEN'))
    await settleFully(c)
    expect(c.store.state.activeTool).toBe('PEN')
    return c
  }

  const vectors = (c: ToolCanvas) => pageLayers(c).filter((node) => node.type === 'VECTOR')

  test('Enter ends a path of three points as a VECTOR of three vertices', async () => {
    const c = await armPen()

    c.click(100, 400)
    c.click(200, 400)
    c.click(200, 480)
    c.press('Enter')

    const last = expectDefined(vectors(c).at(-1), 'vector')
    expect(last.vectorNetwork?.vertices).toHaveLength(3)
  })

  test('Escape with two points keeps the open path', async () => {
    const c = await armPen()
    const before = vectors(c).length

    c.click(350, 400)
    c.click(440, 400)
    c.press('Escape')

    // Figma keeps the path drawn so far.
    expect(vectors(c)).toHaveLength(before + 1)
  })

  test('closing the path on its first point makes a VECTOR with a closed region', async () => {
    const c = await armPen()

    c.click(500, 200)
    c.click(580, 200)
    c.click(540, 270)
    c.click(500, 200)

    const last = expectDefined(vectors(c).at(-1), 'vector')
    expect(last.vectorNetwork?.regions.length).toBeGreaterThan(0)
  })
})
