import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'

import { chooseOption, pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  chosen,
  controlNamed,
  installStorage,
  isOn,
  openSettings,
  resetSettingsState,
  settingsRow,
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

function resetsIn(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-settings-reset]')]
}

function resetOf(row: HTMLElement): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>('button')].filter(
    (button) => button.getAttribute('aria-label') === 'Reset to default'
  )
}

test('a changed setting offers Reset to default, which puts the default back', async () => {
  const panel = (mounted = await openSettings('editor'))
  const editor = testId('settings-editor-panel')
  // Nothing has been changed, so no row offers a reset.
  expect(resetsIn(editor)).toHaveLength(0)

  const zoomSpeed = testId('settings-zoom-speed')
  await chooseOption(panel, zoomSpeed, '2×')
  const row = settingsRow('Zoom speed')
  expect(resetOf(row)).toHaveLength(1)
  expect(resetsIn(editor)).toHaveLength(1)

  pressMouse(expectDefined(resetOf(row)[0]))
  await settleFully(panel)
  expect(chosen(zoomSpeed)).toContain('1×')
  expect(resetOf(settingsRow('Zoom speed'))).toHaveLength(0)
})

test("a changed switch row's text still works its switch, not Reset", async () => {
  const panel = (mounted = await openSettings('editor'))
  const toggle = controlNamed('switch', 'Snap to geometry')
  pressMouse(toggle)
  await settleFully(panel)
  expect(isOn(toggle)).toBe(false)

  const row = settingsRow('Snap to geometry')
  expect(resetOf(row)).toHaveLength(1)
  // The label's control is the switch even with Reset shown, so the row works the switch.
  expect(row.tagName).toBe('LABEL')
  expect((row as HTMLLabelElement).control?.getAttribute('role')).toBe('switch')
  const text = expectDefined(
    [...row.querySelectorAll<HTMLElement>('span')].find(
      (span) => span.textContent?.trim() === 'Snap to geometry'
    )
  )
  text.click()
  await settleFully(panel)
  expect(isOn(controlNamed('switch', 'Snap to geometry'))).toBe(true)
})
