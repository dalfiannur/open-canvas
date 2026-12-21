import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import RenameSelectionDialog from '@/components/selection/RenameSelectionDialog.vue'

import { mountAppKeyboard } from '#tests/helpers/components/app-keyboard'
import { pressKey, settleFully, typeIntoInput, wait } from '#tests/helpers/components/interact'
import {
  mountLayers,
  renameInput,
  settleLayers,
  sizeLayersViewport
} from '#tests/helpers/components/layers'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

let restoreViewport: () => void
beforeAll(() => {
  installDom()
  restoreViewport = sizeLayersViewport()
})
afterAll(async () => {
  restoreViewport()
  await uninstallDom()
})

const mounted: MountedComponent[] = []
afterEach(async () => {
  for (const panel of mounted.splice(0)) panel.unmount()
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
})

test('Mod+R renames the one selected layer in the layers list', async () => {
  const store = createEditorStore()
  const id = store.createShape('RECTANGLE', 0, 0, 40, 40)
  store.select([id])
  const keys = await mountAppKeyboard(store)
  const layers = await mountLayers(store)
  mounted.push(keys.panel, layers)
  await settleLayers(layers)

  keys.pressMod('r', 'KeyR')
  await settleLayers(layers)

  const input = expectDefined(renameInput(layers.root), 'rename input')
  expect(document.activeElement).toBe(input)
  typeIntoInput(input, 'Renamed rectangle')
  pressKey(input, 'Enter', { key: 'Enter' })
  await settleLayers(layers)
  expect(store.graph.getNode(id)?.name).toBe('Renamed rectangle')
})

test('Mod+R opens the bulk rename for several selected layers', async () => {
  const store = createEditorStore()
  const ids = [
    store.createShape('RECTANGLE', 0, 0, 40, 40),
    store.createShape('RECTANGLE', 60, 0, 40, 40)
  ]
  store.select(ids)
  const keys = await mountAppKeyboard(store)
  const dialog = await mountInStore(RenameSelectionDialog, {}, store)
  mounted.push(keys.panel, dialog)

  keys.pressMod('r', 'KeyR')
  await settleFully(dialog)

  const opened = expectDefined(document.querySelector<HTMLElement>('[role=dialog]'), 'dialog')
  expect(opened.textContent).toContain('Rename 2 layers')
  const replacement = expectDefined(
    [...opened.querySelectorAll('label')]
      .find((label) => label.textContent.includes('Rename to'))
      ?.querySelector('input'),
    'Rename to field'
  )
  typeIntoInput(replacement, 'Layer $n')
  await settleFully(dialog)
  button(opened, 'Rename').click()
  await settleFully(dialog)

  expect(ids.map((id) => store.graph.getNode(id)?.name)).toEqual(['Layer 1', 'Layer 2'])
  expect(store.state.renameSelectionOpen).toBe(false)
})
