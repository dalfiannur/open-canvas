import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { effectScope, toRaw } from 'vue'

import { useInterfaceDirection } from '@/app/i18n/direction'
import { settingsDialogOpen } from '@/app/settings/dialog'
import {
  appPreferences,
  DEFAULT_APP_PREFERENCES,
  parseAppPreferences
} from '@/app/settings/preferences/store'
import { appShortcuts } from '@/app/shell/keyboard/registry'
import { closeTab, createDocumentTabWith, getTabsSnapshot } from '@/app/tabs'
import AppMenu from '@/components/shell/AppMenu.vue'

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
import { comboboxNamed, popupEntry } from '#tests/helpers/components/query'
import {
  activateStore,
  chosen,
  click,
  closeSettings,
  controlNamed,
  installStorage,
  dialogText,
  isOn,
  maybeTestId,
  openSettings,
  openSettingsSection,
  resetSettingsState,
  storedItem,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'

beforeAll(async () => {
  await installDom()
  installStorage()
})
afterAll(async () => {
  // Popups close on timers that read the page.
  await wait(50)
  uninstallStorage()
  await uninstallDom()
})

let mounted: MountedComponent | undefined
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  for (const tab of getTabsSnapshot()) await closeTab(tab.id, 'discard')
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  resetSettingsState()
})

/** What the preferences would restore after a reload: what is kept, read back as the app reads it. */
function restoredPreferences() {
  const kept = JSON.stringify(toRaw(appPreferences.value))
  return parseAppPreferences(JSON.parse(kept))
}

/** The direction the interface reads in, as the app's root sets it on the page. */
function interfaceDirection() {
  const scope = effectScope()
  const direction = scope.run(() => useInterfaceDirection())
  const read = direction?.value
  scope.stop()
  return read
}

test('language can be changed from General settings and persists', async () => {
  const panel = await openSettings('general')
  mounted = panel
  await chooseOption(panel, comboboxNamed(document.body, 'Theme'), 'Dark')
  await chooseOption(panel, testId('settings-language'), 'Русский')
  expect(dialogText()).toContain('Настройки')
  expect(chosen(comboboxNamed(document.body, 'Тема'))).toBe('Тёмная')
  expect(chosen(comboboxNamed(document.body, 'Анимации'))).toBe('Как в системе')

  // The window opened again after a reload reads the language and theme the person kept.
  expect(storedItem('open-pencil-locale')).toBe('ru')
  panel.unmount()
  mounted = await openSettings('general')
  expect(testId('settings-language').textContent).toContain('Русский')

  await chooseOption(mounted, testId('settings-language'), 'English')
  expect(dialogText()).toContain('Settings')
  expect(storedItem('open-pencil-locale')).toBe('en')
  expect(chosen(comboboxNamed(document.body, 'Theme'))).toBe('Dark')
  expect(chosen(comboboxNamed(document.body, 'Animations'))).toBe('Follow system')
})

test('Arabic mirrors the interface until mirroring is turned off', async () => {
  const panel = await openSettings('general')
  mounted = panel
  expect(interfaceDirection()).toBe('ltr')
  expect(maybeTestId('settings-mirror-interface')).toBeNull()

  await chooseOption(panel, testId('settings-language'), 'العربية')
  expect(interfaceDirection()).toBe('rtl')

  await click(panel, testId('settings-mirror-interface'))
  expect(interfaceDirection()).toBe('ltr')
  expect(restoredPreferences().appearance.mirrorInterface).toBe(false)
  expect(storedItem('open-pencil-locale')).toBe('ar')

  await click(panel, testId('settings-mirror-interface'))
  expect(interfaceDirection()).toBe('rtl')
  await chooseOption(panel, testId('settings-language'), 'English')
  expect(interfaceDirection()).toBe('ltr')
})

test('general snapping preferences persist and apply to editor sessions', async () => {
  const tab = await createDocumentTabWith('board', () => Promise.resolve())
  const panel = await openSettings('general', tab.store)
  mounted = panel
  await openSettingsSection(panel, 'editor')
  testId('settings-editor-panel')
  const geometry = controlNamed('switch', 'Snap to geometry')
  const objects = controlNamed('switch', 'Snap to objects')
  const pixelGrid = controlNamed('switch', 'Snap to pixel grid')
  expect([geometry, objects, pixelGrid].map(isOn)).toEqual([true, true, true])

  await click(panel, geometry)
  await click(panel, objects)
  await click(panel, pixelGrid)
  const off = { geometry: false, objects: false, pixelGrid: false }
  expect(tab.store.state.snappingPreferences).toEqual(off)

  // A reload restores the kept preferences, and the editor sessions it starts take them.
  expect(restoredPreferences().editing.snapping).toEqual(off)
  await closeSettings(panel)
  panel.unmount()
  mounted = await openSettings('editor', tab.store)
  expect(
    [
      controlNamed('switch', 'Snap to geometry'),
      controlNamed('switch', 'Snap to objects'),
      controlNamed('switch', 'Snap to pixel grid')
    ].map(isOn)
  ).toEqual([false, false, false])
  expect(tab.store.state.snappingPreferences).toEqual(off)
})

test('Preferences menu snapping controls use the same preferences', async () => {
  const tab = await createDocumentTabWith('board', () => Promise.resolve())
  activateStore(tab.store)
  const bar = await mountInStore(AppMenu, {}, tab.store)
  mounted = bar
  await openPopup(bar, testId('menubar-view'))
  const preferences = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find(
    (item) => item.textContent?.trim() === 'Preferences'
  )
  preferences?.focus()
  preferences?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  await settleFully(bar)
  const entry = (name: string) => popupEntry('menuitemcheckbox', name)
  expect(
    ['Snap to geometry', 'Snap to objects', 'Snap to pixel grid'].map((name) =>
      entry(name).getAttribute('aria-checked')
    )
  ).toEqual(['true', 'true', 'true'])
  pressMouse(entry('Snap to objects'))
  await settleFully(bar)
  expect(appPreferences.value.editing.snapping.objects).toBe(false)
  expect(tab.store.state.snappingPreferences.objects).toBe(false)

  const settings = await openSettings('editor', tab.store)
  expect(isOn(controlNamed('switch', 'Snap to objects'))).toBe(false)
  await click(settings, controlNamed('switch', 'Snap to objects'))
  expect(isOn(controlNamed('switch', 'Snap to objects'))).toBe(true)
  settings.unmount()
})

test('settings shortcut preserves the last visited section', async () => {
  const store = activateStore()
  const panel = await openSettings('general', store)
  mounted = panel
  await openSettingsSection(panel, 'services')
  await closeSettings(panel)
  expect(settingsDialogOpen.value).toBe(false)

  const noop = () => undefined
  const opens = appShortcuts({
    store,
    actions: { toggleUI: noop, togglePlay: noop, toggleAI: noop, exportSelectionPNG: noop },
    openFileDialog: noop,
    closeActiveTab: noop,
    createTab: noop,
    openNewFileTab: noop,
    switchAdjacentTab: noop
  }).find((shortcut) => shortcut.id === 'open-settings')
  opens?.run(new KeyboardEvent('keydown', { key: ',', ctrlKey: true }))
  await settleFully(panel)
  expect(settingsDialogOpen.value).toBe(true)
  expect(testId('settings-media-panel')).toBeDefined()
})
