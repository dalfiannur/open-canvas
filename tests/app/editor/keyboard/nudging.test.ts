import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { defineComponent, h, type Component } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'
import StatusLabelMenu from '@/components/statuses/StatusLabelMenu.vue'

import { mountAppKeyboard } from '#tests/helpers/components/app-keyboard'
import { openPopup, pressKey, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { comboboxNamed, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

const mounted: MountedComponent[] = []
afterEach(async () => {
  for (const panel of mounted.splice(0)) panel.unmount()
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
})

/** A rectangle at 100, 100 selected in a document with the app's keyboard over it. */
async function openRectangle(beside?: Component, store: EditorStore = createEditorStore()) {
  const keys = await mountAppKeyboard(store, beside)
  mounted.push(keys.panel)
  const id = store.createShape('RECTANGLE', 100, 100, 60, 60)
  store.select([id])
  const position = () => {
    const { x, y } = expectDefined(store.graph.getNode(id), 'layer')
    return { x, y }
  }
  return { store, id, keys, position }
}

describe('arrow key nudging', () => {
  test('moves the selection by one pixel, or ten with Shift', async () => {
    const { keys, position } = await openRectangle()
    const start = position()

    keys.press('ArrowRight', 'ArrowRight')
    expect(position()).toEqual({ x: start.x + 1, y: start.y })

    keys.press('ArrowDown', 'ArrowDown', { shiftKey: true })
    expect(position()).toEqual({ x: start.x + 1, y: start.y + 10 })
  })

  test('leaves arrow keys to an open list instead of moving the selection', async () => {
    const { keys, position } = await openRectangle(DesignPanel)
    const panel = keys.panel
    await panel.settle()
    const start = position()
    const blendMode = comboboxNamed(section(panel.root, 'Appearance'), 'Blend mode')

    await openPopup(panel, blendMode)
    const list = expectDefined(document.querySelector('[role=listbox]'), 'open list')
    for (const code of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight']) {
      pressKey(document.activeElement ?? list, code)
    }

    expect(position()).toEqual(start)
    pressKey(document.activeElement ?? list, 'Escape')
    await settleFully(panel)
    expect(document.querySelector('[role=listbox]')).toBeNull()
    keys.press('ArrowRight', 'ArrowRight')
    expect(position()).toEqual({ x: start.x + 1, y: start.y })
  })

  test('leaves arrow keys to an open menu that took no focus', async () => {
    const store = createEditorStore()
    const section = store.graph.createNode('SECTION', store.state.currentPageId, {
      x: 300,
      y: 100,
      width: 240,
      height: 160
    })
    store.select([section.id])
    const canvas = document.createElement('canvas')
    document.body.append(canvas)
    canvas.focus()
    const label = { nodeId: section.id, rect: { x: 10, y: 10, width: 80, height: 20 } }
    const { keys } = await openRectangle(
      defineComponent({ render: () => h(StatusLabelMenu, { label, canvas }) }),
      store
    )
    store.select([section.id])
    await settleFully(keys.panel)
    const start = { x: section.x, y: section.y }
    expect(document.querySelector('[data-test-id=status-label-menu]')).not.toBeNull()
    expect(document.activeElement).toBe(canvas)

    pressKey(canvas, 'ArrowRight')
    pressKey(canvas, 'ArrowDown', { shiftKey: true })

    const moved = expectDefined(store.graph.getNode(section.id), 'section')
    expect({ x: moved.x, y: moved.y }).toEqual(start)
    canvas.remove()
  })
})
