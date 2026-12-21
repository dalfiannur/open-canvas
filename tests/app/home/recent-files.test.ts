import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { toRaw } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { recentDocuments, type RecentDocument } from '@/app/recent-files'
import { recentFilesLimit } from '@/app/recent-files/preferences'
import { appRuntimeConfig } from '@/app/runtime/config'
import {
  appPreferences,
  DEFAULT_APP_PREFERENCES,
  parseAppPreferences
} from '@/app/settings/preferences/store'
import { createHomeTab, getTabsSnapshot } from '@/app/tabs'

import { removeAllTabs, tabCloseButton } from '#tests/helpers/components/app-shell'
import { HomeWindow, isHidden } from '#tests/helpers/components/home'
import {
  chooseOption,
  openPopup,
  pressMouse,
  settleFully,
  wait
} from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, popupEntry } from '#tests/helpers/components/query'
import {
  closeSettings,
  controlNamed,
  installStorage,
  openSettings,
  resetSettingsState,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'

beforeAll(async () => {
  await installDom()
  installStorage()
})
afterAll(async () => {
  await wait(50)
  uninstallStorage()
  await uninstallDom()
})

let recentBefore: RecentDocument[]
let mounted: MountedComponent[] = []
let recentFilesWasAvailable: boolean
beforeAll(() => {
  // The browser build lists recent files only when asked with `?recent-files`.
  recentFilesWasAvailable = appRuntimeConfig.recentFiles
  appRuntimeConfig.recentFiles = true
})
afterAll(() => {
  appRuntimeConfig.recentFiles = recentFilesWasAvailable
})
beforeEach(() => {
  recentBefore = recentDocuments.value
  recentDocuments.value = []
})
afterEach(() => {
  for (const panel of mounted) panel.unmount()
  mounted = []
  removeAllTabs()
  recentDocuments.value = recentBefore
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  resetSettingsState()
})

function recentDesigns(count: number): RecentDocument[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `local:/design-${index}.fig`,
    kind: 'local',
    path: `/design-${index}.fig`,
    name: `Recent design ${index}`,
    updatedAt: '2026-01-01T00:00:00.000Z'
  }))
}

async function showHome() {
  createHomeTab()
  const home = await mountInStore(HomeWindow)
  mounted.push(home)
  await settleFully(home)
  return home
}

/** The names of the files Home lists: each file's open button, not its actions menu. */
function listed(home: MountedComponent): string[] {
  return [...home.root.querySelectorAll('[data-slot=document-entry] [data-slot=trigger]')].map(
    (trigger) => trigger.querySelector('[data-slot=name]')?.textContent ?? ''
  )
}

const named = (home: MountedComponent, name: string) =>
  [...home.root.querySelectorAll<HTMLElement>('[data-slot=trigger]')].find(
    (trigger) => trigger.querySelector('[data-slot=name]')?.textContent === name
  )

test('a file leaves Recents from its menu, which keeps no clear-all control', async () => {
  recentDocuments.value = recentDesigns(12)
  const home = await showHome()
  // As in Figma's Recents, the list has no control that clears all of it.
  expect(
    [...home.root.querySelectorAll('button')].some((element) =>
      /clear/i.test(element.getAttribute('aria-label') ?? element.textContent ?? '')
    )
  ).toBe(false)
  expect(listed(home)).toContain('Recent design 0')

  await openPopup(home, button(home.root, 'Actions for Recent design 0'))
  pressMouse(popupEntry('menuitem', 'Remove from recent'))
  await settleFully(home)
  expect(listed(home)).not.toContain('Recent design 0')
  expect(listed(home)).toContain('Recent design 1')
  expect(recentDocuments.value.map(({ name }) => name)).not.toContain('Recent design 0')

  // The list view offers the same item, from a right-click as well as the ⋯ button.
  pressMouse(button(home.root, 'List view'))
  await settleFully(home)
  const row = named(home, 'Recent design 1')
  expect(row).toBeDefined()
  row?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
  await settleFully(home)
  pressMouse(popupEntry('menuitem', 'Remove from recent'))
  await settleFully(home)
  expect(listed(home)).not.toContain('Recent design 1')
  expect(listed(home)).toContain('Recent design 2')
})

test('the recent files limit in General settings updates the list and persists', async () => {
  recentDocuments.value = recentDesigns(12)
  const home = await showHome()
  expect(listed(home)).toHaveLength(10)

  const settings = await openSettings('general')
  mounted.push(settings)
  await chooseOption(settings, controlNamed('combobox', 'Number of recent files'), '25')
  await closeSettings(settings)
  expect(listed(home)).toHaveLength(12)

  // A reload restores the kept limit, and Settings shows it again.
  expect(recentFilesLimit.value).toBe(25)
  // What the preferences keep, read back as the app reads it after a reload.
  const kept = JSON.stringify(toRaw(appPreferences.value))
  const restored = parseAppPreferences(JSON.parse(kept))
  expect(restored.files.recentLimit).toBe(25)
  settings.unmount()
  const reopened = await openSettings('general')
  mounted.push(reopened)
  expect(controlNamed('combobox', 'Number of recent files').textContent?.trim()).toBe('25')
})

test('a wide window focuses the search when Home shows', async () => {
  const home = await showHome()
  const search = home.root.querySelector('input[type=search]')
  expect(document.activeElement).toBe(search)
})

test('opens to the recent-files home and starts a new document', async () => {
  const home = await showHome()
  const tabs = () => [...home.root.querySelectorAll<HTMLElement>('[data-test-id=tabbar-tab]')]
  const closes = () => home.root.querySelectorAll('[data-test-id=tabbar-close]')
  const homePane = () => testId('recent-files-home')

  expect(isHidden(homePane())).toBe(false)
  expect(homePane().textContent).toContain('No recent files yet')
  expect(tabs()).toHaveLength(1)

  pressMouse(testId('home-new-design'))
  await settleFully(home)

  // Home stays pinned first and never closes; the design opens beside it.
  expect(isHidden(homePane())).toBe(true)
  expect(tabs()).toHaveLength(2)
  expect(tabs().at(-1)?.textContent).toContain('Untitled')
  expect(getTabsSnapshot().at(-1)?.store.state.documentKind).toBe('design')
  expect(closes()).toHaveLength(1)

  pressMouse(testId('tabbar-new'))
  await settleFully(home)

  expect(isHidden(homePane())).toBe(false)
  expect(tabs()).toHaveLength(3)
  expect(tabs().at(-1)?.textContent).toContain('New tab')
  expect(document.activeElement).toBe(home.root.querySelector('input[type=search]'))
  expect(closes()).toHaveLength(2)

  const design = expectDefined(tabs().find((tab) => tab.textContent?.includes('Untitled')))
  pressMouse(design)
  await settleFully(home)
  expect(isHidden(homePane())).toBe(true)
  pressMouse(tabCloseButton(design))
  await settleFully(home)

  expect(tabs()).toHaveLength(2)
  expect(isHidden(homePane())).toBe(false)
  expect(getTabsSnapshot().map((tab) => tab.kind)).toEqual(['home', 'new-file'])
})
