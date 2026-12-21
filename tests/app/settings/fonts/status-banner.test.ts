import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'
import FontStatusBanner from '@/components/font-status/FontStatusBanner.vue'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'

import { settleFully, wait } from '#tests/helpers/components/interact'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'
import {
  activateStore,
  controlNamed,
  installStorage,
  isOn,
  resetSettingsState,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'

beforeAll(async () => {
  await installLibraryDom()
  installStorage()
})
afterAll(async () => {
  uninstallStorage()
  await uninstallDom()
})

let mounted: MountedComponent | undefined
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  await wait(30)
  resetSettingsState()
})

const FontChrome = defineComponent({
  setup: () => () => h('div', [h(DesignPanel), h(FontStatusBanner), h(SettingsDialog)])
})

test('a missing font is flagged in the panel and the notice, and its gear opens the font settings', async () => {
  const store = activateStore()
  const panel = (mounted = await mountInStore(FontChrome, {}, store))
  const id = store.createShape('TEXT', 120, 120, 240, 40)
  store.updateNode(id, { text: 'Font settings smoke', fontFamily: 'Missing Test Sans' })
  store.select([id])
  await panel.settle()

  const typography = section(panel.root, 'Typography')
  expect(
    typography.querySelector('[role=img][aria-label^="Missing font: Missing Test Sans"]')
  ).not.toBeNull()
  const banner = () =>
    expectDefined(document.querySelector('[data-test-id=font-status-banner]'), 'font notice')
  await until(
    panel,
    () => document.querySelector('[data-test-id=font-status-banner]') !== null,
    'the notice'
  )
  expect(banner().textContent).toContain('1 font face is unavailable or substituted')

  testId('font-status-toggle').click()
  await settleFully(panel)
  expect(testId('font-status-issue').textContent).toContain('Missing Test Sans Regular → Inter')
  store.clearSelection()
  testId('font-status-select').click()
  await settleFully(panel)
  expect([...store.state.selectedIds]).toEqual([id])
  expect(banner()).toBeDefined()

  button(typography, 'Font settings').click()
  await settleFully(panel)
  expect(testId('settings-section-fonts').getAttribute('aria-selected')).toBe('true')
  const settings = testId('font-settings-panel')
  const online = controlNamed('switch', 'Online fonts', settings)
  const provider = (name: string) => controlNamed('switch', name, settings)
  expect(isOn(online)).toBe(true)
  expect(isOn(provider('Google Fonts'))).toBe(true)
  expect(isOn(provider('Fontsource'))).toBe(true)
  expect(isOn(provider('Bunny Fonts'))).toBe(false)
  expect(isOn(provider('Fontshare'))).toBe(false)

  online.click()
  await settleFully(panel)
  expect(isOn(online)).toBe(false)
  expect(provider('Google Fonts').hasAttribute('disabled')).toBe(true)
  online.click()
  await settleFully(panel)
  expect(isOn(online)).toBe(true)
})
