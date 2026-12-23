import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { createTab, getActiveStore } from '@/app/tabs'
import TabBar from '@/components/tabs/TabBar.vue'

import { removeAllTabs } from '#tests/helpers/components/app/shell'
import { settleFully, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { controlNamed } from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

let bar: MountedComponent | undefined
afterEach(() => {
  bar?.unmount()
  bar = undefined
  removeAllTabs()
})

test('shows preparation status in an inactive tab', async () => {
  const first = createTab()
  first.store.state.documentName = 'Preparing file'
  createTab()
  expect(getActiveStore()).not.toBe(first.store)
  bar = await mountInStore(TabBar)
  first.store.preparationController
    .begin({ kind: 'document-open', phase: 'resolving-fonts', subject: 'preparing.fig' })
    .update({ phase: 'resolving-fonts', completed: 3, total: 4, unit: 'fonts' })
  await settleFully(bar)

  const tab = [...bar.root.querySelectorAll<HTMLElement>('[data-test-id=tabbar-tab]')].find(
    (trigger) => trigger.textContent?.includes('Preparing file')
  )
  expect(tab).toBeDefined()
  const progress = controlNamed('progressbar', 'Preparing document', tab)
  expect(progress.getAttribute('aria-valuenow')).toBe('75')
  // The canvas in front shows its own tab's preparation only, so the loading cover stays away.
  expect(getActiveStore().state.preparation).toBeNull()
})
