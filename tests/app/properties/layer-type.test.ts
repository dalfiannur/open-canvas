import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { openPopup, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, popupEntry } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** Mounts the Design panel over a selected frame, on the page, that holds a rectangle. */
async function panelWithFrame() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 200,
    height: 150
  })
  store.graph.createNode('RECTANGLE', frame.id, { x: 20, y: 20, width: 40, height: 40 })
  store.select([frame.id])
  await panel.settle()
  return { panel, type: () => store.graph.getNode(frame.id)?.type }
}

/** Opens the layer type menu and chooses `name`. */
async function chooseType(panel: MountedComponent, name: string) {
  await openPopup(panel, button(panel.root, 'Layer type'))
  popupEntry('menuitem', name).click()
  await settleFully(panel)
}

test('the layer type menu turns a frame into a group and back', async () => {
  const { panel, type } = await panelWithFrame()
  await chooseType(panel, 'Group')
  expect(type()).toBe('GROUP')
  await chooseType(panel, 'Frame')
  expect(type()).toBe('FRAME')
})

test('the layer type menu turns a frame on the page into a section and back', async () => {
  const { panel, type } = await panelWithFrame()
  await chooseType(panel, 'Section')
  expect(type()).toBe('SECTION')
  await openPopup(panel, button(panel.root, 'Layer type'))
  expect(expectDefined(popupEntry('menuitem', 'Group')).hasAttribute('data-disabled')).toBe(true)
  popupEntry('menuitem', 'Frame').click()
  await settleFully(panel)
  expect(type()).toBe('FRAME')
})
