import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import {
  createModelProfileDraft,
  modelConnectionCredentialStatus,
  saveModelProfileDraft,
  setModelConnectionAPIKey
} from '@/app/ai/models'
import { openSettingsDialog } from '@/app/settings/dialog'

import { settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  controlsNamed,
  fieldLabelled,
  fill,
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
  resetSettingsState()
})

async function press(panel: MountedComponent, target: Element): Promise<void> {
  // A mouse press focuses the control it presses.
  if (target instanceof HTMLElement) {
    target.focus()
    target.click()
  }
  await settleFully(panel)
  // Editors and dialogs animate in and out of view.
  await wait(100)
  await settleFully(panel)
}

const alertDialogs = () =>
  [...document.querySelectorAll('[role=alertdialog]')].map((dialog) =>
    dialog.getAttribute('data-state')
  )

test('Settings disclosures open, close and reopen', async () => {
  const panel = (mounted = await openSettings('tools'))
  // The disclosure's own button, not the group's switch of the same name.
  const trigger = expectDefined(
    [...document.querySelectorAll<HTMLElement>('button[aria-controls]')].find((candidate) =>
      candidate.textContent?.trim().startsWith('Read-only tools')
    )
  )
  const tool = () => controlsNamed('switch', 'get_selection')
  // The list starts open.
  expect(tool()).toHaveLength(1)
  await press(panel, trigger)
  expect(tool()).toHaveLength(0)
  await press(panel, trigger)
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  expect(tool()).toHaveLength(1)
  await press(panel, trigger)
  expect(tool()).toHaveLength(0)
  await press(panel, trigger)
  expect(tool()).toHaveLength(1)
  await press(panel, trigger)
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(tool()).toHaveLength(0)
  expect(testId('app-settings-done')).toBeDefined()
})

test('external Settings requests respect a dirty editor', async () => {
  const panel = (mounted = await openSettings('ai'))
  await press(panel, testId('settings-add-model'))
  const openrouter = testId('settings-model-editor').querySelector<HTMLElement>(
    '[data-provider="openrouter"]'
  )
  if (!openrouter) throw new Error('No OpenRouter choice')
  await press(panel, openrouter)
  const name = fieldLabelled('Name', testId('settings-model-editor'))
  await fill(panel, name, 'Keep this draft')

  openSettingsDialog('services')
  await settleFully(panel)
  expect(alertDialogs()).toEqual(['open'])
  await press(panel, button(document.body, 'Keep editing'))
  expect(name.value).toBe('Keep this draft')

  openSettingsDialog('services')
  await settleFully(panel)
  await press(panel, button(document.body, 'Discard'))
  expect(
    [...document.querySelectorAll('button')].some((candidate) =>
      /Pexels/.test(candidate.textContent ?? '')
    )
  ).toBe(true)
})

test('model credential Clear is staged until Save and Cancel preserves the saved key', async () => {
  const draft = createModelProfileDraft()
  draft.name = 'Credential retention test'
  draft.providerID = 'openai'
  draft.customModelID = 'test-only-model'
  const profile = saveModelProfileDraft(draft)
  await setModelConnectionAPIKey(profile.connectionId, 'test-only-secret')

  const panel = (mounted = await openSettings('ai'))
  const row = () =>
    [...document.querySelectorAll<HTMLElement>('button')].find((candidate) =>
      /Credential retention test/.test(candidate.textContent ?? '')
    )
  const open = async () => {
    const found = row()
    if (!found) throw new Error('No model row')
    await press(panel, found)
  }
  await open()
  const clear = () => testId('provider-settings-clear-key')
  await press(panel, clear())
  expect(await modelConnectionCredentialStatus(profile.connectionId)).toBe('configured')
  await press(panel, button(document.body, 'Cancel'))
  await open()
  await press(panel, clear())
  await press(panel, button(document.body, 'Save model'))
  expect(row()).toBeDefined()
  expect(await modelConnectionCredentialStatus(profile.connectionId)).toBe('missing')
})
