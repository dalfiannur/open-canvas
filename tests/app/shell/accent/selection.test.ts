import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { SELECTION_COLOR } from '@open-pencil/core/constants'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { accentBaseColor, deriveAccentPalette } from '@/app/shell/accent/palette'
import { resolvedAppTheme } from '@/app/shell/theme'

import { pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  activateStore,
  closeSettings,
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

let settings: MountedComponent | undefined
afterEach(async () => {
  settings?.unmount()
  settings = undefined
  await wait(30)
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  resetSettingsState()
})

// Selection chrome, the size pill and the ruler badges all take their color from the canvas's
// selection theme, which the accent decides; what they draw with it is for the canvas to show.
test('selection chrome, size pill and ruler badges follow the accent color', async () => {
  const store = activateStore(createEditorStore())
  settings = await openSettings('general', store)
  await settleFully(settings)

  pressMouse(testId('settings-accent-green'))
  await settleFully(settings)
  await closeSettings(settings)

  const green = deriveAccentPalette(
    accentBaseColor({ kind: 'preset', preset: 'green' }),
    resolvedAppTheme.value
  ).selection
  const theme = expectDefined(store.state.selectionTheme, 'selection theme')
  expect(theme).toEqual(green)
  // Not the blue the canvas starts with.
  expect(theme.color).not.toEqual(SELECTION_COLOR)
  expect(theme.color.g).toBeGreaterThan(theme.color.b)
})
