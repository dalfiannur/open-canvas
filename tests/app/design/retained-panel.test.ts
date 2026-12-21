import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { mountCanvasInput } from '#tests/helpers/components/canvas-input'
import {
  enterNumberField,
  openPopup,
  pressKey,
  settleFully,
  typeNumberField
} from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: { unmount(): void }[] = []
afterEach(() => {
  for (const component of mounted) component.unmount()
  mounted = []
})

/** The Design panel over a selected 320 by 120 frame at 100, 100, with the editor's input beside it. */
async function panelOverFrame() {
  const panel = await mountInStore(DesignPanel)
  const input = await mountCanvasInput(panel.store)
  mounted = [input, panel]
  const { store } = panel
  const id = store.createShape('FRAME', 100, 100, 320, 120)
  store.select([id])
  await panel.settle()
  /** The Width field while the panel is shown, null while frame presets replace it. */
  const width = () => panel.root.querySelector<HTMLElement>('[role=spinbutton][aria-label="Width"]')
  const setTool = async (tool: 'FRAME' | 'SELECT') => {
    store.setTool(tool)
    await panel.settle()
  }
  return { panel, input, store, id, width, setTool }
}

test('reuses one panel without updating its detached fields', async () => {
  const { panel, store, id, width, setTool } = await panelOverFrame()
  const field = expectDefined(width(), 'width field')
  expect(field.getAttribute('aria-valuenow')).toBe('320')
  let mutations = 0
  const observer = new MutationObserver((records) => {
    mutations += records.length
  })
  observer.observe(field, { attributes: true, childList: true, subtree: true })
  try {
    await setTool('FRAME')
    expect(width()).toBeNull()
    await panel.settle()
    observer.takeRecords()
    mutations = 0
    for (let next = 321; next <= 380; next++) store.graph.updateNodePreview(id, { width: next })
    await panel.settle()
    observer.takeRecords()
    expect({
      connected: field.isConnected,
      value: field.getAttribute('aria-valuenow'),
      mutations
    }).toEqual({ connected: false, value: '320', mutations: 0 })

    for (let repeat = 0; repeat < 3; repeat++) {
      await setTool('SELECT')
      expect(width()?.getAttribute('aria-valuenow')).toBe('380')
      expect(width() === field).toBe(true)
      if (repeat < 2) await setTool('FRAME')
    }
  } finally {
    observer.disconnect()
  }
})

test('reuses the panel for a newly drawn frame', async () => {
  const { panel, input, width, setTool } = await panelOverFrame()
  const original = expectDefined(width(), 'width field')
  await setTool('FRAME')
  input.move(500, 350)
  input.down()
  input.glide({ x: 620, y: 430 }, 6)
  input.up()
  await panel.settle()
  expect(width()?.getAttribute('aria-valuenow')).toBe('120')
  expect(width() === original).toBe(true)
})

test('discards an unfinished text edit and restores normal editing on activation', async () => {
  const { panel, input, store, width, setTool } = await panelOverFrame()
  await typeNumberField(panel, expectDefined(width(), 'width field'), '999')
  await setTool('FRAME')
  expect(width()).toBeNull()
  await setTool('SELECT')
  expect(width()?.getAttribute('aria-valuenow')).toBe('320')
  await enterNumberField(panel, expectDefined(width(), 'width field'), '400')
  expect(width()?.getAttribute('aria-valuenow')).toBe('400')

  // The shortcuts of the editor, not a field's, take the key once the edit has ended.
  input.press('Backspace')
  await panel.settle()
  expect(width()).toBeNull()
  expect(store.state.selectedIds.size).toBe(0)
})

test('restores a bound width when a live text edit is deactivated', async () => {
  const { panel, store, id, width, setTool } = await panelOverFrame()
  const collection = store.graph.createCollection('Retention')
  const variable = store.graph.createVariable('Width/shared', 'FLOAT', collection.id, 320)
  store.bindVariable(id, 'width', variable.id)
  await panel.settle()
  await typeNumberField(panel, expectDefined(width(), 'width field'), '999')
  await setTool('FRAME')
  expect(width()).toBeNull()
  await setTool('SELECT')
  expect(width()?.getAttribute('aria-valuenow')).toBe('320')
  expect({
    binding: store.selectedNode.value?.boundVariables.width,
    interactive: store.isInteractiveEditing()
  }).toEqual({ binding: variable.id, interactive: false })
})

test('removes open paint portals and does not reopen them on activation', async () => {
  const { panel, width, setTool } = await panelOverFrame()
  const swatch = () =>
    expectDefined(
      panel.root.querySelector<HTMLElement>('[data-test-id="fill-picker-swatch"]'),
      'fill swatch'
    )
  const dialogs = () => document.querySelectorAll('[role=dialog]').length
  await openPopup(panel, swatch())
  expect(dialogs()).toBe(1)
  await setTool('FRAME')
  await until(panel, () => dialogs() === 0, 'the portal to go')
  await setTool('SELECT')
  await settleFully(panel)
  expect(width()).not.toBeNull()
  expect(dialogs()).toBe(0)
  await openPopup(panel, swatch())
  expect(dialogs()).toBe(1)
  pressKey(document.body, 'Escape')
  await until(panel, () => dialogs() === 0, 'the picker to close')
})

test('cancels a held scrub before retaining the panel', async () => {
  const { panel, store, width, setTool } = await panelOverFrame()
  const field = expectDefined(width(), 'width field')
  const pointer = (type: string, x: number) =>
    field.dispatchEvent(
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
  pointer('pointerdown', 500)
  for (let step = 1; step <= 4; step++) pointer('pointermove', 500 + step * 10)
  await panel.settle()
  expect(field.getAttribute('aria-valuenow')).toBe('360')
  await setTool('FRAME')
  expect(width()).toBeNull()
  expect({ width: store.selectedNode.value?.width, preview: store.isInteractiveEditing() }).toEqual(
    { width: 320, preview: false }
  )
  pointer('pointerup', 540)
  await setTool('SELECT')
  expect(width()?.getAttribute('aria-valuenow')).toBe('320')
  await enterNumberField(panel, expectDefined(width(), 'width field'), '400')
  expect(width()?.getAttribute('aria-valuenow')).toBe('400')
  store.undoAction()
  await panel.settle()
  expect(width()?.getAttribute('aria-valuenow')).toBe('320')
})
