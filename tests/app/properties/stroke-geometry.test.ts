import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { DEFAULT_SHAPE_FILL } from '@open-pencil/core/constants'
import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { enterNumberField, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, section, spinbutton } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** Mounts the Design panel over `count` selected rectangles. */
async function panelWithRects(count: number) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const ids = Array.from(
    { length: count },
    (_, index) =>
      store.graph.createNode('RECTANGLE', store.state.currentPageId, {
        x: index * 180,
        width: 120,
        height: 80,
        fills: [{ ...DEFAULT_SHAPE_FILL }]
      }).id
  )
  store.select(ids)
  await panel.settle()
  return { store, ids, panel }
}

async function addStroke(panel: MountedComponent) {
  button(section(panel.root, 'Stroke'), 'Add stroke').click()
  await panel.settle()
}

/** The stroke settings popover, which Reka renders into the document body. */
function settings(): HTMLElement | undefined {
  return (
    [...document.querySelectorAll<HTMLElement>('[role=dialog]')].find(
      (element) => element.getAttribute('aria-label') === 'Stroke settings'
    ) ?? undefined
  )
}

async function openSettings(panel: MountedComponent): Promise<HTMLElement> {
  button(section(panel.root, 'Stroke'), 'Stroke settings').click()
  await panel.settle()
  await wait(0)
  return expectDefined(settings(), 'stroke settings popover')
}

/** Closes the popover as Escape does. */
async function closeSettings(panel: MountedComponent) {
  const dialog = expectDefined(settings(), 'stroke settings popover')
  dialog.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
  )
  await panel.settle()
  await wait(0)
  expect(settings()).toBeUndefined()
}

function geometry(panel: MountedComponent, ids: string[]) {
  return ids.map((id) => {
    const node = panel.store.graph.getNode(id)
    return node
      ? {
          cap: node.strokeCap,
          join: node.strokeJoin,
          miterLimit: node.strokeMiterLimit,
          paintCaps: node.strokes.map((stroke) => stroke.cap),
          paintJoins: node.strokes.map((stroke) => stroke.join)
        }
      : null
  })
}

test('shows geometry controls only after a stroke is added', async () => {
  const { panel } = await panelWithRects(1)
  expect(document.querySelector('[data-property="stroke-cap"]')).toBeNull()

  await addStroke(panel)
  const dialog = await openSettings(panel)
  expect(dialog.querySelector('[data-property="stroke-cap"]')).not.toBeNull()
  expect(dialog.querySelector('[data-property="stroke-join"]')).not.toBeNull()
  expect(dialog.querySelector('[data-property="stroke-miter-limit"]')).not.toBeNull()
})

test('updates cap, join, and miter state from compact controls', async () => {
  const { ids, panel } = await panelWithRects(1)
  await addStroke(panel)
  const dialog = await openSettings(panel)

  button(dialog, 'Round cap').click()
  await panel.settle()
  button(dialog, 'Bevel join').click()
  await panel.settle()
  await enterNumberField(panel, spinbutton(dialog, 'Miter limit'), '12')

  expect(geometry(panel, ids)).toEqual([
    {
      cap: 'ROUND',
      join: 'BEVEL',
      miterLimit: 12,
      paintCaps: ['ROUND'],
      paintJoins: ['BEVEL']
    }
  ])

  await closeSettings(panel)
  panel.store.undo.undo()
  expect(geometry(panel, ids)[0]?.miterLimit).toBe(4)
})

test('applies mixed multi-selection joins in one undo step', async () => {
  const { store, ids, panel } = await panelWithRects(2)
  for (const id of ids) {
    store.select([id])
    await panel.settle()
    await addStroke(panel)
  }
  store.select(ids)
  await panel.settle()
  const dialog = await openSettings(panel)

  button(dialog, 'Round join').click()
  await panel.settle()
  expect(geometry(panel, ids).map((value) => value?.join)).toEqual(['ROUND', 'ROUND'])

  await closeSettings(panel)
  panel.store.undo.undo()
  expect(geometry(panel, ids).map((value) => value?.join)).toEqual(['MITER', 'MITER'])
})
