import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { DEFAULT_THEME } from '@/app/settings/theme'
import { accentPreference } from '@/app/shell/accent'
import { animationsEnabled } from '@/app/shell/motion'
import { getAppTheme, resolvedAppTheme, setAppTheme } from '@/app/shell/theme'

import {
  chooseOption,
  enterNumberField,
  pressKey,
  pressMouse,
  settleFully,
  wait
} from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { comboboxNamed, spinbutton } from '#tests/helpers/components/query'
import {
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
  uninstallStorage()
  await uninstallDom()
})

let mounted: MountedComponent | undefined
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  resetSettingsState()
})

test('Accent color recolors the interface and a cancelled custom pick restores it', async () => {
  const panel = (mounted = await openSettings('general'))
  const initial = JSON.stringify(accentPreference.value)
  const green = testId('settings-accent-green')
  const custom = testId('settings-accent-custom')

  pressMouse(green)
  await settleFully(panel)
  expect(green.getAttribute('aria-checked')).toBe('true')
  const chosen = JSON.stringify(accentPreference.value)
  expect(chosen).not.toBe(initial)

  pressMouse(custom)
  await settleFully(panel)
  await enterNumberField(panel, spinbutton(document.body, 'Red'), '0')
  expect(custom.getAttribute('aria-pressed')).toBe('true')
  expect(JSON.stringify(accentPreference.value)).not.toBe(chosen)
  pressKey(document.activeElement ?? document.body, 'Escape')
  await settleFully(panel)
  await wait(50)
  expect(JSON.stringify(accentPreference.value)).toBe(chosen)
  expect(green.getAttribute('aria-checked')).toBe('true')
})

test('Appearance groups theme and animation controls, and the theme choice sticks', async () => {
  const panel = (mounted = await openSettings('general'))
  const appearance = expectDefined(
    [...document.querySelectorAll<HTMLElement>('section')].find(
      (element) =>
        element.getAttribute('aria-labelledby') && element.textContent?.startsWith('Appearance')
    )
  )
  expect(comboboxNamed(appearance, 'Animations')).toBeDefined()
  const theme = comboboxNamed(appearance, 'Theme')
  await chooseOption(panel, theme, 'Light')
  expect(getAppTheme()).toBe('light')
  expect(resolvedAppTheme.value).toBe('light')
  expect(theme.textContent?.trim()).toBe('Light')
  await chooseOption(panel, theme, 'Dark')
  expect(getAppTheme()).toBe('dark')
  expect(resolvedAppTheme.value).toBe('dark')
  await chooseOption(panel, theme, 'Auto')
  expect(getAppTheme()).toBe('auto')
  setAppTheme(DEFAULT_THEME)
})

test('animation preference offers the Off override, and Follow system puts it back', async () => {
  const panel = (mounted = await openSettings('general'))
  const animations = comboboxNamed(document.body, 'Animations')
  expect(animationsEnabled.value).toBe(true)
  await chooseOption(panel, animations, 'Off')
  expect(appPreferences.value.appearance.animations).toBe('off')
  expect(animationsEnabled.value).toBe(false)
  await chooseOption(panel, animations, 'Follow system')
  expect(appPreferences.value.appearance.animations).toBe('system')
  expect(animationsEnabled.value).toBe(true)
})
