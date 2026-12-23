import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { mountAppKeyboard, type AppKeyboard } from '#tests/helpers/components/app/keyboard'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

const mounted: MountedComponent[] = []
afterEach(() => {
  for (const panel of mounted.splice(0)) panel.unmount()
})

/** A document with the app's keyboard over it and `count` rectangles drawn, each its own undo step. */
async function openDrawn(count: number) {
  const store = createEditorStore()
  const keys = await mountAppKeyboard(store)
  mounted.push(keys.panel)
  for (let index = 0; index < count; index++) {
    store.select([store.createShape('RECTANGLE', 100 + index * 100, 100, 60, 60)])
  }
  return { store, keys }
}

const layerCount = (store: EditorStore) => store.graph.getChildren(store.state.currentPageId).length

const undo = (keys: AppKeyboard) => keys.pressMod('z', 'KeyZ')
const redo = (keys: AppKeyboard) => keys.pressMod('Z', 'KeyZ', { shiftKey: true })

describe('undo and redo', () => {
  test('Mod+Z undoes the last action', async () => {
    const { store, keys } = await openDrawn(1)
    expect(layerCount(store)).toBe(1)

    undo(keys)

    expect(layerCount(store)).toBe(0)
  })

  test('Mod+Shift+Z redoes the undone action', async () => {
    const { store, keys } = await openDrawn(1)
    undo(keys)
    expect(layerCount(store)).toBe(0)

    redo(keys)

    expect(layerCount(store)).toBe(1)
  })
})

describe('undo and redo across keyboard layouts', () => {
  // Each press is the character a layout types and the physical key it sits on.
  const presses = [
    { layout: 'QWERTZ', label: 'Z', key: 'z', code: 'KeyY', shift: false, action: 'undo' },
    { layout: 'QWERTZ', label: 'Shift+Z', key: 'Z', code: 'KeyY', shift: true, action: 'redo' },
    { layout: 'QWERTZ', label: 'Y', key: 'y', code: 'KeyZ', shift: false, action: 'redo' },
    { layout: 'AZERTY', label: 'Z', key: 'z', code: 'KeyW', shift: false, action: 'undo' },
    { layout: 'Russian', label: 'Я', key: 'я', code: 'KeyZ', shift: false, action: 'undo' },
    { layout: 'Russian', label: 'Shift+Я', key: 'Я', code: 'KeyZ', shift: true, action: 'redo' }
  ] as const

  for (const { layout, label, key, code, shift, action } of presses) {
    test(`${layout} mod+${label} runs ${action}`, async () => {
      const { store, keys } = await openDrawn(2)
      undo(keys)
      expect(layerCount(store)).toBe(1)

      keys.pressMod(key, code, { shiftKey: shift })

      expect(layerCount(store)).toBe(action === 'undo' ? 0 : 2)
    })
  }
})
