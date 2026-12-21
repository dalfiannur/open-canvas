import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { DEFAULT_SHAPE_FILL } from '@open-pencil/core/constants'

import DesignPanel from '@/components/DesignPanel.vue'

import { enterNumberField, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let panel: MountedComponent
let id: string
beforeEach(async () => {
  panel = await mountInStore(DesignPanel)
  const { store } = panel
  id = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 200,
    y: 200,
    width: 120,
    height: 120,
    fills: [{ ...DEFAULT_SHAPE_FILL }]
  }).id
  store.select([id])
  await panel.settle()
})
afterEach(() => panel.unmount())

const tick = () => wait(0)
const field = () => panel.root.querySelector<HTMLElement>('[data-property="skew"]')

/** The selected layer's rotation and skew, in degrees. */
function turn() {
  const node = panel.store.graph.getNode(id)
  return node && [node.rotation, node.skew]
}

/** Reka renders the menu into the document body. */
function menuItem(role: 'menuitem' | 'menuitemradio', name: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(`[role=${role}]`)].find(
    (element) => element.textContent?.trim() === name
  )
}

async function openPopup() {
  button(panel.root, 'Isometric').click()
  await panel.settle()
  await tick()
}

async function choose(role: 'menuitem' | 'menuitemradio', name: string) {
  const item = menuItem(role, name)
  if (!item) throw new Error(`No menu item "${name}"`)
  item.click()
  await panel.settle()
  await tick()
}

test('the cube menu lays a layer on a face, marks it, and lays it flat', async () => {
  expect(field()).toBeNull()
  await openPopup()
  expect(menuItem('menuitem', 'Lay flat')?.hasAttribute('data-disabled')).toBe(true)
  await choose('menuitemradio', 'Left face')
  expect(turn()).toEqual([30, 30])
  expect(field()).not.toBeNull()

  await openPopup()
  expect(menuItem('menuitemradio', 'Left face')?.getAttribute('aria-checked')).toBe('true')
  expect(menuItem('menuitemradio', 'Top face')?.getAttribute('aria-checked')).toBe('false')
  expect(menuItem('menuitem', 'Skew…')).toBeUndefined()
  await choose('menuitem', 'Lay flat')
  expect(turn()).toEqual([0, 0])
})

test('Skew… opens the field ready to type, and undo takes the angle back', async () => {
  await openPopup()
  await choose('menuitem', 'Skew…')
  await tick()
  expect(document.activeElement).toBe(field()?.querySelector('input') ?? null)
  const input = field()
  if (!input) throw new Error('The skew field is not shown')
  await enterNumberField(panel, input, '20')
  expect(turn()).toEqual([0, 20])
  panel.store.undo.undo()
  expect(turn()).toEqual([0, 0])
})
