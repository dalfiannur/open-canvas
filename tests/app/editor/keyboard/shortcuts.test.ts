import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { defineComponent, h, type Component } from 'vue'

import type { Tool } from '@open-pencil/core'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import SelectionToolbar from '@/components/figjam/SelectionToolbar.vue'

import { mountAppKeyboard } from '#tests/helpers/components/app/keyboard'
import { modKey } from '#tests/helpers/components/canvas-input'
import { pressKey, settleFully } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

const mounted: MountedComponent[] = []
afterEach(() => {
  for (const panel of mounted.splice(0)) panel.unmount()
})

/** The canvas's size in screen pixels, which zooming to fit and about the centre read. */
const VIEWPORT = { width: 1000, height: 700 }

/** An empty document with the app's keyboard over it. */
async function openDocument(store: EditorStore = createEditorStore(), beside?: Component) {
  store.setViewportSize(VIEWPORT.width, VIEWPORT.height)
  const keys = await mountAppKeyboard(store, beside)
  mounted.push(keys.panel)
  return { store, keys }
}

function addRect(store: EditorStore, x = 100, y = 100, width = 60, height = 60) {
  return store.createShape('RECTANGLE', x, y, width, height)
}

/** The page's layers, bottom to top. */
function pageChildren(store: EditorStore) {
  return store.graph.getChildren(store.state.currentPageId)
}

/** The init that holds the app's `Mod` down on this platform. */
function modifier(): KeyboardEventInit {
  return modKey() === 'Meta' ? { metaKey: true } : { ctrlKey: true }
}

/** A key pressed on the page, as the window hears it, and whether the editor stopped the browser's own action. */
function pressedAndStopped(key: string, code: string, init: KeyboardEventInit = {}) {
  const event = pressKey(document.body, code, { key, ...init })
  return { stopped: event.defaultPrevented, shiftKey: event.shiftKey }
}

describe('tool keys', () => {
  const picks: [label: string, key: string, code: string, tool: Tool, init?: KeyboardEventInit][] =
    [
      ['V', 'v', 'KeyV', 'SELECT'],
      ['R', 'r', 'KeyR', 'RECTANGLE'],
      ['O', 'o', 'KeyO', 'ELLIPSE'],
      ['F', 'f', 'KeyF', 'FRAME'],
      ['A', 'a', 'KeyA', 'FRAME'],
      ['T', 't', 'KeyT', 'TEXT'],
      ['L', 'l', 'KeyL', 'LINE'],
      ['P', 'p', 'KeyP', 'PEN'],
      ['H', 'h', 'KeyH', 'HAND'],
      ['Shift+S', 'S', 'KeyS', 'SECTION', { shiftKey: true }]
    ]
  for (const [label, key, code, tool, init] of picks) {
    test(`${label} picks ${tool}`, async () => {
      const { store, keys } = await openDocument()
      // Start from a tool the key does not pick, so a key that did nothing shows.
      store.setTool(tool === 'ELLIPSE' ? 'RECTANGLE' : 'ELLIPSE')

      keys.press(key, code, init)

      expect(store.state.activeTool).toBe(tool)
    })
  }

  test('S alone leaves the tool and the browser as they were', async () => {
    const { store } = await openDocument()
    store.setTool('RECTANGLE')

    expect(pressedAndStopped('s', 'KeyS').stopped).toBe(false)

    expect(store.state.activeTool).toBe('RECTANGLE')
  })
})

describe('selection keys', () => {
  test('Mod+A selects every layer of the page', async () => {
    const { store, keys } = await openDocument()
    addRect(store)
    addRect(store, 200, 100)
    store.clearSelection()

    keys.pressMod('a', 'KeyA')

    expect(store.state.selectedIds.size).toBe(2)
  })

  test('Escape clears the selection and goes back to the Select tool', async () => {
    const { store, keys } = await openDocument()
    store.select([addRect(store)])
    store.setTool('RECTANGLE')

    keys.press('Escape', 'Escape')

    expect(store.state.selectedIds.size).toBe(0)
    expect(store.state.activeTool).toBe('SELECT')
  })

  test('Backspace deletes the selection', async () => {
    const { store, keys } = await openDocument()
    addRect(store)
    addRect(store, 200, 100)
    keys.pressMod('a', 'KeyA')
    expect(store.state.selectedIds.size).toBe(2)

    keys.press('Backspace', 'Backspace')

    expect(pageChildren(store)).toHaveLength(0)
  })

  test('Mod+D duplicates the selection', async () => {
    const { store, keys } = await openDocument()
    store.select([addRect(store)])

    keys.pressMod('d', 'KeyD')

    expect(pageChildren(store)).toHaveLength(2)
  })
})

describe('stacking order keys', () => {
  test('] brings the selection to the front', async () => {
    const { store, keys } = await openDocument()
    const bottom = addRect(store)
    addRect(store)
    store.select([bottom])

    keys.press(']', 'BracketRight')

    expect(pageChildren(store).at(-1)?.id).toBe(bottom)
  })

  test('[ sends the selection to the back', async () => {
    const { store, keys } = await openDocument()
    addRect(store)
    const top = addRect(store)
    store.select([top])

    keys.press('[', 'BracketLeft')

    expect(pageChildren(store)[0]?.id).toBe(top)
  })
})

describe('group keys', () => {
  test('Mod+G groups the selection and Mod+Shift+G ungroups it', async () => {
    const { store, keys } = await openDocument()
    store.select([addRect(store), addRect(store, 200, 100)])

    keys.pressMod('g', 'KeyG')
    const group = expectDefined(
      pageChildren(store).find((node) => node.type === 'GROUP'),
      'group'
    )
    expect(group.childIds).toHaveLength(2)

    keys.pressMod('G', 'KeyG', { shiftKey: true })
    expect(pageChildren(store).some((node) => node.type === 'GROUP')).toBe(false)
    expect(pageChildren(store)).toHaveLength(2)
  })
})

describe('toggling the interface', () => {
  test('Mod+\\ shows and hides it', async () => {
    const { store, keys } = await openDocument()
    const before = store.state.showUI

    keys.pressMod('\\', 'Backslash')
    expect(store.state.showUI).toBe(!before)

    keys.pressMod('\\', 'Backslash')
    expect(store.state.showUI).toBe(before)
  })

  test('leaves the keys to the canvas under the selection toolbar, with the interface hidden', async () => {
    const store = createEditorStore()
    const canvas = document.createElement('canvas')
    document.body.append(canvas)
    const { keys } = await openDocument(
      store,
      defineComponent({
        render: () => h(SelectionToolbar, { canvas, view: store.state, hidden: false })
      })
    )
    const bottom = addRect(store)
    store.select([addRect(store, 200, 100)])
    await settleFully(keys.panel)
    const toolbar = () => document.querySelector('[data-test-id=selection-toolbar]')
    keys.pressMod('\\', 'Backslash')
    expect(store.state.showUI).toBe(false)
    expect(toolbar()).not.toBeNull()

    keys.press('Backspace', 'Backspace')

    expect(pageChildren(store).map((node) => node.id)).toEqual([bottom])
    canvas.remove()
  })
})

describe('opacity digits', () => {
  const opacity = (store: EditorStore, id: string) => store.graph.getNode(id)?.opacity

  test('combine into one value and undo as one interaction', async () => {
    const { store, keys } = await openDocument()
    const id = addRect(store)
    store.select([id])

    keys.press('2', 'Digit2')
    keys.press('8', 'Digit8')
    expect(opacity(store, id)).toBe(0.28)

    keys.pressMod('z', 'KeyZ')
    expect(opacity(store, id)).toBe(1)

    keys.pressMod('Z', 'KeyZ', { shiftKey: true })
    expect(opacity(store, id)).toBe(0.28)
  })

  test('map 0 to 100% and 00 to 0%', async () => {
    const { store, keys } = await openDocument()
    const first = addRect(store)
    store.select([first])
    keys.press('5', 'Digit5')
    expect(opacity(store, first)).toBe(0.5)

    // Another layer starts a new number, as the digits of the first are not its own.
    const second = addRect(store, 200, 100)
    store.select([second])
    keys.press('0', 'Digit0')
    expect(opacity(store, second)).toBe(1)
    keys.press('0', 'Digit0')
    expect(opacity(store, second)).toBe(0)
  })

  test('are not taken from shifted digits or NumLock-off navigation keys', async () => {
    const { store, keys } = await openDocument()
    const id = addRect(store)
    store.select([id])
    keys.press('5', 'Digit5')

    keys.press('3', 'Digit3', { shiftKey: true })
    // The End key of the numpad with NumLock off reports the digit's code, not its key.
    const end = pressedAndStopped('End', 'Numpad1')

    expect(end.stopped).toBe(false)
    expect(opacity(store, id)).toBe(0.5)
  })
})

describe('zoom keys', () => {
  test('Mod+=, Mod+Shift+= and Mod+- zoom the canvas and stop the browser zooming the page', async () => {
    const { store } = await openDocument()
    store.zoomTo100()

    const zoomedIn = pressedAndStopped('=', 'Equal', modifier())
    const zoomIn = store.state.zoom
    const zoomedInShifted = pressedAndStopped('+', 'Equal', {
      ...modifier(),
      shiftKey: true
    })
    const zoomInShifted = store.state.zoom
    const zoomedOut = pressedAndStopped('-', 'Minus', modifier())

    expect(zoomedIn).toEqual({ stopped: true, shiftKey: false })
    expect(zoomedInShifted).toEqual({ stopped: true, shiftKey: true })
    expect(zoomedOut).toEqual({ stopped: true, shiftKey: false })
    expect(zoomIn).toBeGreaterThan(1)
    expect(zoomInShifted).toBeGreaterThan(zoomIn)
    expect(store.state.zoom).toBeLessThan(zoomInShifted)
  })

  test('Shift+= and - zoom about the centre of the canvas', async () => {
    const { store, keys } = await openDocument()
    store.zoomTo100()
    const center = { x: VIEWPORT.width / 2, y: VIEWPORT.height / 2 }
    const before = store.screenToCanvas(center.x, center.y)

    keys.press('+', 'Equal', { shiftKey: true })
    const zoomedIn = store.state.zoom
    const afterIn = store.screenToCanvas(center.x, center.y)
    keys.press('-', 'Minus')

    expect(zoomedIn).toBeGreaterThan(1)
    expect(store.state.zoom).toBeLessThan(zoomedIn)
    expect(afterIn.x).toBeCloseTo(before.x)
    expect(afterIn.y).toBeCloseTo(before.y)
  })

  test('Mod+0 zooms to 100%', async () => {
    const { store, keys } = await openDocument()
    store.state.zoom = 2

    keys.pressMod('0', 'Digit0')

    expect(store.state.zoom).toBe(1)
  })

  /** Two 60 px layers 200 px apart on the page, the first selected, the canvas zoomed far out. */
  async function twoLayers() {
    const opened = await openDocument()
    const { store } = opened
    const first = addRect(store, 100, 100)
    addRect(store, 300, 250)
    store.select([first])
    store.state.zoom = 0.25
    return opened
  }

  /** Each layer's box on screen, and whether it lies wholly inside the canvas. */
  function screenBoxes(store: EditorStore) {
    const { width, height } = store.getViewportSize()
    const { zoom, panX, panY } = store.state
    return pageChildren(store).map((node) => {
      const box = store.graph.getAbsoluteBounds(node.id)
      const [left, top] = [box.x * zoom + panX, box.y * zoom + panY]
      const [right, bottom] = [left + box.width * zoom, top + box.height * zoom]
      const shown = left >= 0 && top >= 0 && right <= width && bottom <= height
      return { left, top, right, bottom, shown, side: Math.min(width, height) }
    })
  }

  const fits = [
    ['Mod+1 zooms to fit', true, '1', 'Digit1', false],
    ['Mod+2 zooms to selection', true, '2', 'Digit2', true],
    ['Shift+1 zooms to fit', false, '!', 'Digit1', false],
    ['Shift+2 zooms to selection', false, '@', 'Digit2', true]
  ] as const
  for (const [label, withMod, key, code, selection] of fits) {
    test(label, async () => {
      const { store, keys } = await twoLayers()

      if (withMod) keys.pressMod(key, code)
      else keys.press(key, code, { shiftKey: true })

      const [first, second] = screenBoxes(store)
      if (!first || !second) throw new Error('Expected two layers on the page')
      expect(first.shown).toBe(true)
      // Zoom to selection fills the canvas with the selected one alone; fit spreads both across it.
      expect(second.shown).toBe(!selection)
      const span = selection
        ? first.bottom - first.top
        : Math.max(second.right - first.left, second.bottom - first.top)
      expect(span).toBeGreaterThan(first.side * (selection ? 0.5 : 0.75))
      // Both layers span 260 px at 100%, and Figma zooms past it.
      expect(store.state.zoom).toBeGreaterThan(1)
    })
  }
})

describe('Shift+A', () => {
  test('toggles auto-layout on the selected frame', async () => {
    const { store, keys } = await openDocument()
    const frame = store.createShape('FRAME', 100, 100, 200, 200)
    store.select([frame])
    const layout = () => store.graph.getNode(frame)?.layoutMode
    expect(layout()).toBe('NONE')

    keys.press('A', 'KeyA', { shiftKey: true })
    expect(layout()).toBe('VERTICAL')

    keys.press('A', 'KeyA', { shiftKey: true })
    expect(layout()).toBe('NONE')
  })
})
