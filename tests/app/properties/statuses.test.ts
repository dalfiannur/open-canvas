import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'
import StatusesDialog from '@/components/statuses/StatusesDialog.vue'

import { chooseOption, pressKey, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** The Design panel next to the statuses dialog, which the app's workspace mounts beside it. */
const PanelWithDialog = defineComponent({
  render: () => [h(DesignPanel), h(StatusesDialog)]
})

/** Mounts the panel and the dialog over a selected section holding a frame. */
async function panelWithSection() {
  const panel = await mountInStore(PanelWithDialog)
  mounted = panel
  const { store } = panel
  const created = store.graph.createNode('SECTION', store.state.currentPageId, {
    name: 'Checkout',
    x: 120,
    y: 160,
    width: 400,
    height: 260,
    fills: [
      { type: 'SOLID', color: { r: 0.95, g: 0.95, b: 0.95, a: 1 }, visible: true, opacity: 1 }
    ]
  })
  store.graph.createNode('FRAME', created.id, {
    name: 'Cart',
    x: 40,
    y: 60,
    width: 160,
    height: 120
  })
  store.select([created.id])
  await panel.settle()
  const id = created.id
  const statusOf = () => store.graph.getNode(id)?.status ?? null
  const dialog = () => document.querySelector<HTMLElement>('[data-test-id=statuses-dialog]')
  const openDialog = async () => {
    button(section(panel.root, 'Status'), 'Edit statuses…').click()
    await settleFully(panel)
    return expectDefined(dialog(), 'statuses dialog')
  }
  return { panel, store, id, statusOf, dialog, openDialog }
}

const stateRow = (dialog: ParentNode, id: string) =>
  dialog.querySelectorAll(`[data-state-id=${JSON.stringify(id)}]`)

test('sets a status from the Status section', async () => {
  const { panel, statusOf } = await panelWithSection()
  await chooseOption(panel, button(section(panel.root, 'Status'), 'Add status'), 'Ready for dev')
  expect(statusOf()).toBe('ready-for-dev')
})

test('dialog edits stay a draft that says what it changes until Apply, one undo step', async () => {
  const { panel, store, id, statusOf, dialog, openDialog } = await panelWithSection()
  store.setStatus([id], 'ready-for-dev')
  await panel.settle()
  const open = await openDialog()
  const apply = () => button(open, 'Apply')
  expect(apply().disabled).toBe(true)

  button(
    expectDefined(stateRow(open, 'ready-for-dev')[0] as HTMLElement | undefined, 'status row'),
    'Delete status'
  ).click()
  await settleFully(panel)
  expect(open.querySelector('[data-test-id=statuses-unresolved]')).not.toBeNull()
  expect(apply().disabled).toBe(true)
  expect(statusOf()).toBe('ready-for-dev')

  const removed = expectDefined(
    open.querySelector<HTMLElement>('[data-test-id=status-removed-row]'),
    'removed row'
  )
  await chooseOption(panel, button(removed, 'Move to'), 'Completed')
  expect(open.querySelectorAll('[data-test-id=statuses-unresolved]')).toHaveLength(0)
  expect(statusOf()).toBe('ready-for-dev')

  apply().click()
  await settleFully(panel)
  expect(statusOf()).toBe('completed')
  expect(stateRow(open, 'ready-for-dev')).toHaveLength(0)

  pressKey(expectDefined(dialog()), 'KeyZ', { key: 'z', ctrlKey: true })
  await settleFully(panel)
  expect(statusOf()).toBe('ready-for-dev')
  expect(stateRow(open, 'ready-for-dev')).toHaveLength(1)
  pressKey(expectDefined(dialog()), 'KeyZ', { key: 'z', ctrlKey: true, shiftKey: true })
  await settleFully(panel)
  expect(statusOf()).toBe('completed')
})

test('closing the dialog with edits not applied asks before discarding them', async () => {
  const { panel, store, openDialog, dialog } = await panelWithSection()
  const open = await openDialog()
  const name = expectDefined(
    [...open.querySelectorAll<HTMLInputElement>('input[aria-label=Name]')][0],
    'name input'
  )
  name.value = 'Renamed'
  name.dispatchEvent(new Event('input', { bubbles: true }))
  name.dispatchEvent(new Event('change', { bubbles: true }))
  pressKey(name, 'Enter')
  await settleFully(panel)
  button(open, 'Close').click()
  await settleFully(panel)
  const confirm = expectDefined(
    document.querySelector<HTMLElement>('[role=alertdialog]'),
    'discard confirmation'
  )
  button(confirm, 'Discard').click()
  await settleFully(panel)
  expect(dialog()).toBeNull()
  expect(store.statusWorkflow().states.map((state) => state.name)).not.toContain('Renamed')
})
