import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, spyOn, test } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { getRecoveryStore, resetRecoveryStoreForTests } from '@/app/document/recovery'
import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import { setRecoveryRuntimeOverride } from '@/app/document/recovery/preferences'
import * as recoverySession from '@/app/document/recovery/session'
import { toast } from '@/app/shell/ui'
import { createHomeTab, getTabsSnapshot } from '@/app/tabs'
import { refreshRecoverableSnapshots, recoverable } from '@/app/tabs/recovery'
import RecoverySection from '@/components/home/recovery/RecoverySection.vue'

import { removeAllTabs } from '#tests/helpers/components/app/shell'
import { waitFor } from '#tests/helpers/components/chat/panel'
import { pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { clearToasts } from '#tests/helpers/toasts'

beforeAll(installDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

let mounted: MountedComponent | undefined
beforeEach(() => {
  // The page's worker cannot parse in this window, so the bytes are read in place of Core's reader.
  spyOn(figModule, 'readFigFile').mockImplementation(async (file) =>
    readCopy(new Uint8Array(await file.arrayBuffer()))
  )
  // Home lists copies only while recovery is on, which component tests turn off.
  setRecoveryRuntimeOverride(true)
  resetRecoveryStoreForTests(createMemoryRecoveryStore())
  createHomeTab()
})
afterEach(() => {
  mock.restore()
  mounted?.unmount()
  mounted = undefined
  removeAllTabs()
  clearToasts()
  resetRecoveryStoreForTests()
  setRecoveryRuntimeOverride(false)
})

/** A copy of a document holding one rectangle called `rectangle`, as a window left it behind. */
async function writeCopy(id: string, sessionId: string, rectangle: string): Promise<void> {
  await getRecoveryStore().write({
    id,
    sessionId,
    documentName: rectangle,
    figBytes: new TextEncoder().encode(rectangle)
  })
}

/** What reading the copy's bytes gives: a document holding the rectangle the bytes name. */
function readCopy(bytes: Uint8Array): SceneGraph {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0])
  graph.createNode('RECTANGLE', page.id, {
    name: new TextDecoder().decode(bytes),
    width: 240,
    height: 140
  })
  return graph
}

/** Home's Unsaved work, listing the copies recovery found. */
async function mountRecovery(crashed: string[] = []) {
  const states = { live: new Set<string>(), crashed: new Set(crashed) }
  const spy = spyOn(recoverySession, 'recoverySessionStates')
  spy.mockImplementation(async () => states)
  try {
    await refreshRecoverableSnapshots()
  } finally {
    spy.mockRestore()
  }
  mounted = await mountInStore(RecoverySection, { view: 'grid', snapshots: recoverable.value })
  await settleFully(mounted)
  return mounted
}

const cards = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>('[data-slot="document-entry"]')
]

test('lists a crashed window’s copy as a crash’s and a kept copy without saying so', async () => {
  await writeCopy('lost', 'crashed-window', 'Crashed recovery rectangle')
  await writeCopy('kept', 'closed-window', 'Retained recovery rectangle')
  const { root } = await mountRecovery(['crashed-window'])

  const [lost, kept] = [
    cards(root).find((card) => card.textContent?.includes('Crashed recovery rectangle')),
    cards(root).find((card) => card.textContent?.includes('Retained recovery rectangle'))
  ]
  expect(lost?.querySelector('[data-slot="metadata"]')?.textContent).toContain('Kept after a crash')
  expect(kept?.querySelector('[data-slot="metadata"]')?.textContent).not.toContain(
    'Kept after a crash'
  )
})

test('opening a copy twice at once restores it into one tab holding its content', async () => {
  await writeCopy('kept', 'closed-window', 'Retained recovery rectangle')
  const home = await mountRecovery()
  const { root } = home
  const trigger = expectDefined(cards(root)[0]?.querySelector<HTMLElement>('[data-slot="trigger"]'))
  const before = getTabsSnapshot().length

  // Both clicks arrive before the first copy is read.
  trigger.click()
  trigger.click()
  const restored = () => getTabsSnapshot().find((tab) => tab.store.getRecoveryId() === 'kept')
  await waitFor(home, () => restored()?.store.state.documentName === 'Retained recovery rectangle')
  expect(getTabsSnapshot()).toHaveLength(before + 1)
  const { graph } = expectDefined(restored()).store
  expect(Array.from(graph.getAllNodes(), ({ name }) => name)).toContain(
    'Retained recovery rectangle'
  )
})

test('a copy another running window has does not open here and says why', async () => {
  await writeCopy('shared', 'other-window', 'Shared recovery rectangle')
  const { root } = await mountRecovery()
  const before = getTabsSnapshot().length
  const spy = spyOn(recoverySession, 'recoverySessionStates')
  spy.mockImplementation(async () => ({ live: new Set(['other-window']), crashed: new Set() }))
  try {
    pressMouse(expectDefined(cards(root)[0]?.querySelector('[data-slot="trigger"]')))
    await wait(100)
  } finally {
    spy.mockRestore()
  }

  expect(getTabsSnapshot()).toHaveLength(before)
  expect(toast.toasts.value.some((entry) => entry.variant === 'error')).toBe(true)
})
