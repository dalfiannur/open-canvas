import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h, toRaw } from 'vue'

import { asDouble } from '@open-pencil/test-support/doubles'

import type { AIModelSettings } from '@/app/ai/models'
import { closeAISetup, openAISetup } from '@/app/ai/models/settings/onboarding/dialog'
import { aiModelSettings } from '@/app/ai/models/store'
import { OPENROUTER_CALLBACK_CHANNEL } from '@/app/ai/providers/openrouter/sign-in'
import { openSettingsDialog, settingsDialogOpen } from '@/app/settings/dialog'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import AISetupDialog from '@/components/settings/ai-setup/AISetupDialog.vue'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'

import { chooseOption, settleFully, typeIntoInput, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { comboboxNamed, button } from '#tests/helpers/components/query'
import {
  activateStore,
  chosen,
  controlNamed,
  fieldLabelled,
  installStorage,
  maybeTestId,
  stubFetch,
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

const SERVER_URL = 'http://ai-setup.test/v1'
const Host = defineComponent({ render: () => [h(SettingsDialog), h(AISetupDialog)] })

let mounted: MountedComponent | undefined
let restoreFetch: (() => void) | undefined
const initialSettings: AIModelSettings = structuredClone(toRaw(aiModelSettings.value))
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  restoreFetch?.()
  restoreFetch = undefined
  aiModelSettings.value = structuredClone(initialSettings)
  settingsDialogOpen.value = false
  closeAISetup()
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
})

/** Opens guided setup from the AI page of Settings, as its Run guided setup button does. */
async function openGuidedSetup() {
  const panel = await mountInStore(Host, {}, activateStore())
  mounted = panel
  openSettingsDialog('ai')
  await settleFully(panel)
  testId('settings-run-ai-setup').click()
  await settleFully(panel)
  const setup = testId('ai-setup-dialog')
  expect(setup.querySelector('h2')?.textContent).toBe('What should AI help with?')
  return { panel, setup }
}

test('guided setup opens from AI settings and hands off to advanced settings', async () => {
  const { panel, setup } = await openGuidedSetup()
  button(setup, 'Advanced settings').click()
  await settleFully(panel)
  expect(maybeTestId('ai-setup-dialog')).toBeNull()
  expect(testId('settings-add-model')).toBeDefined()
})

test('guided setup opened from the chat hands off to the models page of Settings', async () => {
  const panel = await mountInStore(Host, {}, activateStore())
  mounted = panel
  openAISetup()
  await settleFully(panel)
  expect(settingsDialogOpen.value).toBe(false)
  button(testId('ai-setup-dialog'), 'Advanced settings').click()
  await settleFully(panel)
  expect(maybeTestId('ai-setup-dialog')).toBeNull()
  expect(settingsDialogOpen.value).toBe(true)
  expect(testId('settings-add-model')).toBeDefined()
})

/** Answers the connection test like an OpenAI-compatible server would. */
function chatCompletion(model: string): Response {
  return Response.json({
    id: 'chatcmpl-ai-setup',
    object: 'chat.completion',
    created: 0,
    model,
    choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
  })
}

test('guided setup connects a local server and saves it as the design model', async () => {
  const fetchStub = stubFetch(() => chatCompletion('qwen3-coder:30b'))
  restoreFetch = fetchStub.restore
  const { panel, setup } = await openGuidedSetup()
  const next = button(setup, 'Continue')
  next.click()
  await settleFully(panel)
  controlNamed('checkbox', 'Local model or company server', setup).click()
  await settleFully(panel)
  next.click()
  await settleFully(panel)

  // The server covers the design goal, so setup skips the pay-as-you-go question.
  expect(setup.querySelector('h2')?.textContent).toBe('Connect your AI')
  expect(next.disabled).toBe(true)
  typeIntoInput(fieldLabelled('Base URL', setup), SERVER_URL)
  typeIntoInput(fieldLabelled('Model ID', setup), 'qwen3-coder:30b')
  // The runtime needs a stored key even for servers that ignore it.
  typeIntoInput(fieldLabelled('API Key', setup, false), 'local-server-key')
  await panel.settle()
  button(setup, 'Test connection').click()
  await settleFully(panel)
  await wait(50)
  await settleFully(panel)
  expect(next.disabled).toBe(false)
  next.click()
  await settleFully(panel)

  button(setup, 'Finish setup').click()
  await settleFully(panel)
  expect(setup.querySelector('h2')?.textContent).toBe('AI is ready')
  button(setup, 'Done').click()
  await settleFully(panel)

  const models = testId('settings-model-list')
  const model = [...models.querySelectorAll<HTMLElement>('[data-model-id]')].find((row) =>
    row.textContent?.includes('qwen3-coder:30b')
  )
  expect(model).toBeDefined()
  // The saved key shows without reopening Settings.
  expect(model?.textContent).toContain('Connected')
  expect(models.textContent).not.toContain('Design model')
  expect(fetchStub.requests.some((request) => request.url.startsWith(SERVER_URL))).toBe(true)
})

/**
 * Stands in for the sign-in popup: the page OpenRouter opens redirects back with a code, which
 * the callback page relays to the app over its channel, as the browser does.
 */
function stubSignInPopup(): () => void {
  const original = window.open
  window.open = () => {
    const popup = {
      closed: false,
      close() {
        popup.closed = true
      },
      location: {
        set href(url: string) {
          const params = new URL(url).searchParams
          const relay = new BroadcastChannel(OPENROUTER_CALLBACK_CHANNEL)
          // oxlint-disable-next-line unicorn/require-post-message-target-origin -- A BroadcastChannel has no target origin.
          relay.postMessage(`code=e2e-code&state=${params.get('state')}`)
          relay.close()
        }
      }
    }
    return asDouble<Window>(popup)
  }
  return () => {
    window.open = original
  }
}

test('guided setup signs in with OpenRouter without pasting a key', async () => {
  const exchanges: unknown[] = []
  const keyChecks: (string | null)[] = []
  const fetchStub = stubFetch(async (request) => {
    if (request.url.endsWith('/auth/keys')) {
      exchanges.push(await request.json())
      return Response.json({ key: 'sk-or-e2e-key' })
    }
    if (request.url.endsWith('/api/v1/key')) {
      keyChecks.push(request.headers.get('authorization'))
      return Response.json({ data: { label: 'Open Canvas', is_free_tier: false } })
    }
    return chatCompletion('anthropic/claude-sonnet-5')
  })
  const restorePopup = stubSignInPopup()
  restoreFetch = () => {
    fetchStub.restore()
    restorePopup()
  }
  const { panel, setup } = await openGuidedSetup()
  const next = button(setup, 'Continue')
  next.click()
  await settleFully(panel)
  next.click()
  await settleFully(panel)
  button(setup, 'Add OpenRouter (pay as you go)').click()
  await settleFully(panel)

  expect(next.disabled).toBe(true)
  button(setup, 'Sign in with OpenRouter').click()
  await wait(100)
  await settleFully(panel)
  // Setup checks the key with OpenRouter itself instead of asking for a connection test.
  expect(
    [...setup.querySelectorAll('[role=status]')].some((status) =>
      status.textContent?.includes('Signed in to OpenRouter')
    )
  ).toBe(true)
  expect(() => fieldLabelled('API Key', setup, false)).toThrow()
  expect(next.disabled).toBe(false)
  expect(exchanges).toEqual([
    { code: 'e2e-code', code_verifier: expect.any(String), code_challenge_method: 'S256' }
  ])
  expect(keyChecks).toEqual(['Bearer sk-or-e2e-key'])

  next.click()
  await settleFully(panel)
  // Role choices read "<model> · <provider>"; the catalog decides which models those are.
  const design = comboboxNamed(setup, 'Design agent')
  const fast = comboboxNamed(setup, 'Fast tasks')
  const designModel = chosen(design).split(' · ')[0]?.trim() ?? ''
  const recommendedFast = chosen(fast)
  expect(recommendedFast).not.toMatch(/Same as Design/)
  await chooseOption(panel, fast, 'Same as Design')
  expect(chosen(fast)).toMatch(/Same as Design/)
  button(setup, 'Use recommended setup').click()
  await settleFully(panel)
  expect(chosen(fast)).toBe(recommendedFast)
  const fastModel = recommendedFast.split(' · ')[0]?.trim() ?? ''
  button(setup, 'Finish setup').click()
  await settleFully(panel)
  expect(setup.querySelector('h2')?.textContent).toBe('AI is ready')
  button(setup, 'Done').click()
  await settleFully(panel)

  const models = testId('settings-model-list')
  for (const name of [designModel, fastModel]) {
    const model = [...models.querySelectorAll<HTMLElement>('[data-model-id]')].find((row) =>
      row.textContent?.includes(name)
    )
    expect(model?.textContent).toContain('Connected')
  }
})
