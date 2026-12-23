import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { defineComponent, h } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import { createHomeTab, createTab, getTabsSnapshot } from '@/app/tabs'
import UnsavedChangesDialog from '@/components/document/UnsavedChangesDialog.vue'

import { removeAllTabs } from '#tests/helpers/components/app/shell'
import { HomeWindow, isHidden } from '#tests/helpers/components/home'
import { pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  controlNamed,
  controlsNamed,
  settleUntil,
  testId
} from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

const Window = defineComponent({
  setup: () => () => h('div', [h(HomeWindow), h(UnsavedChangesDialog)])
})

let mounted: MountedComponent | undefined
let store: ReturnType<typeof createEditorStore>
beforeEach(async () => {
  // Files that ran before leave their tabs behind, and the close button pressed below is the first.
  removeAllTabs()
  createHomeTab()
  store = createEditorStore()
  createTab(store)
  store.createShape('RECTANGLE', 100, 100, 100, 100)
  mounted = await mountInStore(Window, {}, store)
  await settleFully(mounted)
  expect(dirtyMarks()).toHaveLength(1)
})
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  removeAllTabs()
})

const dirtyMarks = () => document.querySelectorAll('[role=img][aria-label="Unsaved changes"]')

/** Presses the tab's close button, which asks what to do with the changes. */
async function closeDirtyTab(): Promise<HTMLElement> {
  const panel = expectDefined(mounted)
  pressMouse(expectDefined(panel.root.querySelector('[data-test-id=tabbar-close]')))
  // Closing writes the recovery copy first, which takes the fake database a few timers.
  await settleUntil(
    panel,
    () => controlsNamed('alertdialog', /Save changes to/, document.body, false).length > 0
  )
  return controlNamed('alertdialog', /Save changes to/, document.body, false)
}

test('Cancel retains the dirty document and recovery does not mark it saved', async () => {
  await store.persistRecoveryNow()
  const dialog = await closeDirtyTab()
  expect(document.activeElement).toBe(button(dialog, 'Save'))

  pressMouse(button(dialog, 'Cancel'))
  await settleFully(expectDefined(mounted))
  expect(controlsNamed('alertdialog', /Save changes to/, document.body, false)).toHaveLength(0)
  expect(dirtyMarks()).toHaveLength(1)
  expect(store.hasUnsavedChanges()).toBe(true)
  expect(getTabsSnapshot().some((tab) => tab.store === store)).toBe(true)
})

test('Don’t Save closes the document', async () => {
  const dialog = await closeDirtyTab()

  pressMouse(button(dialog, 'Don’t Save'))
  await settleFully(expectDefined(mounted))
  await settleFully(expectDefined(mounted))
  expect(getTabsSnapshot().some((tab) => tab.store === store)).toBe(false)
  expect(isHidden(testId('recent-files-home'))).toBe(false)
  expect(dirtyMarks()).toHaveLength(0)
})
