import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { recentDocuments } from '@/app/recent-files'
import { createHomeTab } from '@/app/tabs'

import { removeAllTabs } from '#tests/helpers/components/app/shell'
import { HomeWindow } from '#tests/helpers/components/home'
import { pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

let recentBefore: typeof recentDocuments.value
beforeEach(() => {
  recentBefore = recentDocuments.value
  // The view switch shows once there is a file to arrange.
  recentDocuments.value = [
    {
      id: 'local:/design.fig',
      kind: 'local',
      path: '/design.fig',
      name: 'Recent design',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }
  ]
})
afterEach(() => {
  recentDocuments.value = recentBefore
  removeAllTabs()
})

test('the home view selection stays selected, whichever view is chosen again', async () => {
  createHomeTab()
  const home = await mountInStore(HomeWindow)
  await settleFully(home)
  const grid = () => button(home.root, 'Grid view')
  const list = () => button(home.root, 'List view')
  expect(home.root.querySelectorAll('[aria-label="Grid view"]')).toHaveLength(1)
  expect(grid().getAttribute('aria-pressed')).toBe('true')

  pressMouse(grid())
  await settleFully(home)
  expect(grid().getAttribute('aria-pressed')).toBe('true')

  pressMouse(list())
  await settleFully(home)
  expect(list().getAttribute('aria-pressed')).toBe('true')
  expect(grid().getAttribute('aria-pressed')).toBe('false')
  expect(home.root.querySelector('[data-slot=document-entry] [data-slot=preview]')).toBeNull()
  home.unmount()
})
