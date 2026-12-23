import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { clearInMemoryClipboardHTML } from '@/app/editor/clipboard/memory'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { toast } from '@/app/shell/ui'

import { mountAppKeyboard } from '#tests/helpers/components/app/keyboard'
import {
  chooseFromCopyPasteAs,
  dispatchClipboardEvent,
  installTauriClipboard,
  mountClipboardEvents,
  pressModAlt,
  type TauriClipboard
} from '#tests/helpers/components/clipboard'
import { mountCanvasMenu } from '#tests/helpers/components/context-menu'
import { until } from '#tests/helpers/components/libraries'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas, loadCanvasResources } from '#tests/helpers/libraries/pixels'
import { clearToasts } from '#tests/helpers/toasts'

beforeAll(async () => {
  await loadCanvasResources()
  installDom()
})
afterAll(uninstallDom)

let clipboard: TauriClipboard
const mounted: MountedComponent[] = []
const stores: EditorStore[] = []
beforeEach(() => {
  clipboard = installTauriClipboard()
})
afterEach(() => {
  for (const panel of mounted.splice(0)) panel.unmount()
  for (const store of stores.splice(0)) store.dispose()
  clearInMemoryClipboardHTML()
  clearToasts()
  clipboard.uninstall()
})

const SOURCE = { x: 100, y: 150, width: 120, height: 80 }
const TARGET = { x: 400, y: 150, width: 120, height: 80 }

const centre = (rect: typeof SOURCE) => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2
})

/**
 * A document of two rectangles, the first rounded and half transparent, with the app's keyboard
 * and clipboard over a canvas.
 */
async function drawRects() {
  const store = createEditorStore()
  stores.push(store)
  await attachCanvas(store)
  const events = await mountClipboardEvents(store)
  const keys = await mountAppKeyboard(store)
  mounted.push(events, keys.panel)
  const sourceId = store.createShape('RECTANGLE', SOURCE.x, SOURCE.y, SOURCE.width, SOURCE.height)
  store.updateNode(sourceId, { cornerRadius: 12, opacity: 0.5 })
  const targetId = store.createShape('RECTANGLE', TARGET.x, TARGET.y, TARGET.width, TARGET.height)
  const selectedLook = () => {
    const [id] = store.state.selectedIds
    const node = id ? store.graph.getNode(id) : undefined
    return node ? { id, cornerRadius: node.cornerRadius, opacity: node.opacity } : null
  }
  const layerCount = () => store.graph.getChildren(store.state.currentPageId).length
  const untilLook = (expected: { cornerRadius: number; opacity: number }) =>
    until(
      events,
      () => {
        const look = selectedLook()
        return look?.cornerRadius === expected.cornerRadius && look.opacity === expected.opacity
      },
      'the look to be pasted'
    )
  return { store, events, keys, sourceId, targetId, selectedLook, layerCount, untilLook }
}

test('Alt+Cmd+C then Alt+Cmd+V moves the look of one layer to another, in one undo step', async () => {
  const { store, events, keys, sourceId, targetId, selectedLook, layerCount, untilLook } =
    await drawRects()
  store.select([targetId])
  const before = expectDefined(selectedLook(), 'target look')
  expect(before.cornerRadius).toBe(0)

  store.select([sourceId])
  pressModAlt('c')
  await until(
    events,
    () => toast.toasts.value.some((entry) => entry.message === 'Copied properties.'),
    'the copy to be confirmed'
  )

  store.select([targetId])
  pressModAlt('v')
  await untilLook({ cornerRadius: 12, opacity: 0.5 })
  expect(selectedLook()).toEqual({ id: before.id, cornerRadius: 12, opacity: 0.5 })

  // Paste skips what Copy properties wrote, as in Figma.
  const layers = layerCount()
  const pasteSnapshot = spyOn(store, 'pasteSnapshot')
  dispatchClipboardEvent('paste')
  await until(events, () => pasteSnapshot.mock.calls.length > 0, 'the paste to read the clipboard')
  await pasteSnapshot.mock.results[0]?.value
  expect(layerCount()).toBe(layers)

  keys.pressMod('z', 'KeyZ')
  expect(selectedLook()).toEqual(before)
})

test('Paste properties reads an ordinary copy of a layer', async () => {
  const { store, events, sourceId, targetId, selectedLook, untilLook } = await drawRects()
  store.select([sourceId])
  dispatchClipboardEvent('copy')
  await until(events, () => clipboard.snapshot().text === 'Rectangle 1', 'the copy')

  store.select([targetId])
  pressModAlt('v')

  await untilLook({ cornerRadius: 12, opacity: 0.5 })
  expect(selectedLook()).toMatchObject({ cornerRadius: 12, opacity: 0.5 })
})

test('the Copy/Paste as menu copies and pastes properties', async () => {
  const { store, selectedLook, sourceId, untilLook } = await drawRects()
  const menu = await mountCanvasMenu(store)
  mounted.push(menu.panel)
  const fromMenu = async (rect: typeof SOURCE, testId: string) => {
    const { x, y } = centre(rect)
    await menu.rightClick(x, y)
    await chooseFromCopyPasteAs(menu, testId)
  }

  await fromMenu(SOURCE, 'context-copy-properties')
  expect(selectedLook()?.id).toBe(sourceId)
  await fromMenu(TARGET, 'context-paste-properties')

  await untilLook({ cornerRadius: 12, opacity: 0.5 })
  expect(selectedLook()?.id).not.toBe(sourceId)
  expect(selectedLook()).toMatchObject({ cornerRadius: 12, opacity: 0.5 })
})
