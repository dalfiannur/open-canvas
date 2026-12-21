import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { DEFAULT_APP_PREFERENCES, appPreferences } from '@/app/settings/preferences/store'

import { chooseOption, pressKey, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { comboboxNamed } from '#tests/helpers/components/query'
import {
  accessibleDescription,
  chosen,
  fill,
  installStorage,
  openSettings,
  resetSettingsState,
  settingsRow,
  spinbuttonIn,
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
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  resetSettingsState()
})

test('chat step limit validates, persists and preserves reasoning preferences', async () => {
  const panel = await openSettings('ai')
  mounted = panel
  // The control must sit in a row that names it; an accessible name alone left it unlabeled.
  const row = settingsRow('Maximum steps per message')
  expect(row.textContent).toContain('For built-in AI only')
  const limit = comboboxNamed(row, 'Maximum steps per message')
  expect(chosen(limit)).toBe('50')
  // The numeric field only appears behind the custom option.
  expect(spinbuttonIn(row, /.*/)).toBeUndefined()
  await chooseOption(panel, limit, 'Custom…')

  const custom = expectDefined(spinbuttonIn(row, /Maximum steps per message/), 'custom field')
  for (const invalid of ['', '0', '1.5', '1001']) {
    await fill(panel, custom, invalid)
    pressKey(custom, 'Enter')
    await panel.settle()
    expect(custom.getAttribute('aria-invalid')).toBe('true')
    expect(accessibleDescription(custom)).toMatch(/Enter a whole number from 1 to 1000/)
  }

  await fill(panel, custom, '137')
  pressKey(custom, 'Enter')
  await panel.settle()
  expect(custom.getAttribute('aria-invalid')).toBe('false')

  const reasoning = comboboxNamed(document.body, 'Reasoning display')
  await chooseOption(panel, reasoning, 'Expanded by default')

  // After a reload, the window reads the kept preferences.
  expect(appPreferences.value.chat).toMatchObject({
    maxAgentSteps: 137,
    reasoningDisplay: 'expanded'
  })
  panel.unmount()
  const reopened = await openSettings('ai')
  mounted = reopened
  const reopenedRow = settingsRow('Maximum steps per message')
  const reopenedLimit = comboboxNamed(reopenedRow, 'Maximum steps per message')
  // A value outside the presets keeps the custom option selected.
  expect(chosen(reopenedLimit)).toBe('Custom…')
  expect(spinbuttonIn(reopenedRow, /Maximum steps per message/)?.value).toBe('137')
  expect(chosen(comboboxNamed(document.body, 'Reasoning display'))).toBe('Expanded by default')

  // A preset commits without revealing the field, and an invalid draft is not saved.
  await chooseOption(reopened, reopenedLimit, '200')
  expect(chosen(reopenedLimit)).toBe('200')
  expect(appPreferences.value.chat.maxAgentSteps).toBe(200)
  reopened.unmount()
  mounted = await openSettings('ai')
  const presetRow = settingsRow('Maximum steps per message')
  expect(chosen(comboboxNamed(presetRow, 'Maximum steps per message'))).toBe('200')
  expect(spinbuttonIn(presetRow, /.*/)).toBeUndefined()
})
