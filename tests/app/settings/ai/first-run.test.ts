import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { toRaw } from 'vue'

import type { AIModelSettings } from '@/app/ai/models'
import { closeAISetup, offerAISetupOnFirstRun } from '@/app/ai/models/settings/onboarding/dialog'
import { aiModelSettings } from '@/app/ai/models/store'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import AISetupDialog from '@/components/settings/ai-setup/AISetupDialog.vue'

import { settleFully, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  installStorage,
  maybeTestId,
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

const initialSettings: AIModelSettings = structuredClone(toRaw(aiModelSettings.value))
const CONFIGURED_MODEL_SETTINGS: AIModelSettings = {
  version: 1,
  connections: [
    {
      id: 'connection-anthropic',
      providerID: 'anthropic',
      customBaseURL: '',
      customAPIType: 'completions',
      credentialProfileId: 'connection-anthropic'
    }
  ],
  models: [
    {
      id: 'model-sonnet',
      name: 'Claude Sonnet 5',
      connectionId: 'connection-anthropic',
      modelID: 'claude-sonnet-5',
      customModelID: '',
      maxOutputTokens: 16_384,
      thinkingLevel: 'default',
      capabilities: ['tools', 'vision']
    }
  ],
  assignments: { design: 'model-sonnet', review: 'design', fast: 'design', vision: 'design' }
}

let mounted: MountedComponent | undefined
beforeEach(() => {
  aiModelSettings.value = structuredClone(initialSettings)
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
})
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  closeAISetup()
  aiModelSettings.value = structuredClone(initialSettings)
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
})

test('a fresh install offers guided AI setup once and remembers skipping it', async () => {
  const panel = await mountInStore(AISetupDialog)
  mounted = panel
  // The offer is made while the workspace starts, where a first run begins.
  expect(offerAISetupOnFirstRun({ inTour: false })).toBe(true)
  await settleFully(panel)
  const setup = maybeTestId('ai-setup-dialog')
  expect(setup?.querySelector('h2')?.textContent).toBe('Welcome to Open Canvas')
  button(setup ?? document.body, 'Start designing').click()
  await settleFully(panel)
  expect(maybeTestId('ai-setup-dialog')).toBeNull()

  // The next start, which reads the kept answer, makes no offer.
  expect(offerAISetupOnFirstRun({ inTour: false })).toBe(false)
  await settleFully(panel)
  expect(maybeTestId('ai-setup-dialog')).toBeNull()
})

test('an install with a configured model never sees the first-run offer', async () => {
  aiModelSettings.value = CONFIGURED_MODEL_SETTINGS
  const panel = await mountInStore(AISetupDialog)
  mounted = panel
  expect(offerAISetupOnFirstRun({ inTour: false })).toBe(false)
  await settleFully(panel)
  expect(maybeTestId('ai-setup-dialog')).toBeNull()
})
