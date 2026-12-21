import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { pressKey, typeNumberField } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, propertyField, spinbutton } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** A frame of the page, selected under a mounted Design panel. */
async function selectedFrame(props: Parameters<MountedComponent['store']['updateNode']>[1]) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const id = store.createShape('FRAME', 100, 100, 320, 240)
  store.updateNode(id, props)
  store.select([id])
  await panel.settle()
  return { panel, store, node: () => expectDefined(store.graph.getNode(id), 'frame') }
}

test('wrap clears automatic spacing and restores both properties with one Undo', async () => {
  const { panel, store, node } = await selectedFrame({
    layoutMode: 'HORIZONTAL',
    layoutWrap: 'NO_WRAP',
    primaryAxisAlign: 'SPACE_BETWEEN'
  })
  const state = () => [node().layoutWrap, node().primaryAxisAlign]

  button(panel.root, 'Wrap layout').click()
  await panel.settle()
  expect(state()).toEqual(['WRAP', 'MIN'])

  store.undoAction()
  expect(state()).toEqual(['NO_WRAP', 'SPACE_BETWEEN'])
})

test('layout guide live numeric edits form one Undo record', async () => {
  const { panel, store, node } = await selectedFrame({
    layoutGrids: [
      {
        pattern: 'COLUMNS',
        count: 5,
        gutterSize: 20,
        offset: 0,
        visible: true,
        color: { r: 1, g: 0, b: 0, a: 0.1 }
      }
    ]
  })
  const value = () => node().layoutGrids[0]?.count

  propertyField(panel.root, 'layout-guide-settings').click()
  await panel.settle()
  // Each keystroke previews on the frame; Enter ends the edit as one step.
  const field = spinbutton(document.body, 'Count')
  await typeNumberField(panel, field, '12')
  const input = await typeNumberField(panel, field, '18')
  pressKey(input, 'Enter')
  await panel.settle()
  expect(value()).toBe(18)

  store.undoAction()
  expect(value()).toBe(5)
})
