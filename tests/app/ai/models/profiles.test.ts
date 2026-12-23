import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { fetchStub } from '@open-pencil/test-support/fetch'

import { overrideDocumentChatTransports } from '@/app/ai/chat/document'
import { aiModelSettings, designModelProfile } from '@/app/ai/models'
import { resetModelsDevCatalogForTests } from '@/app/ai/models/catalog'
import { settingsDialogOpen } from '@/app/settings/dialog'
import { toast } from '@/app/shell/ui'

import { CATALOG_ONLY_MODEL } from '#tests/helpers/chat/catalog'
import {
  allByTestId,
  byTestId,
  configureChat,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { openPopup, settleFully } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { button, optionMatching, optionTexts, popupEntry } from '#tests/helpers/components/query'
import {
  click,
  closeSettings,
  fill,
  openSettings,
  testId
} from '#tests/helpers/components/settings-dialog'
import { clearToasts } from '#tests/helpers/toasts'

beforeAll(installDom)
afterAll(uninstallDom)

const realFetch = globalThis.fetch
let chat: MountedChat | undefined
beforeEach(() => {
  resetModelsDevCatalogForTests()
})
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
  globalThis.fetch = realFetch
  settingsDialogOpen.value = false
  clearToasts()
})

function profileTrigger(panel: MountedChat): HTMLElement {
  const trigger = byTestId(panel.root, 'chat-profile-selector')
  if (!trigger) throw new Error('No model picker')
  return trigger
}

test('Design profile selector exposes provider and capabilities', async () => {
  chat = await mountChat()
  // The model reads images, as the catalog says of the one the e2e saved.
  for (const profile of aiModelSettings.value.models) profile.capabilities = ['tools', 'vision']
  await settleFully(chat)
  await openPopup(chat, profileTrigger(chat))

  expect(document.body.textContent).toContain('Design agent')
  const option = optionMatching(document.body, /Claude Sonnet/)
  expect(option.textContent).toContain('OpenRouter')
  expect(option.querySelector('[aria-label="Image input"]')).not.toBeNull()
  expect(button(document.body, 'Manage models and roles…')).toBeDefined()
})

/** The model picker's Manage models and roles…, which opens Settings with the models listed. */
async function openModelSettings(panel: MountedChat) {
  await openPopup(panel, profileTrigger(panel))
  button(document.body, 'Manage models and roles…').click()
  expect(settingsDialogOpen.value).toBe(true)
  return openSettings('ai', panel.store)
}

/** The Settings row of the Design model. */
function designModelRow(): HTMLElement {
  const row = document.querySelector<HTMLElement>(
    `[data-model-id=${JSON.stringify(designModelProfile.value?.id)}]`
  )
  if (!row) throw new Error('The Design model is not listed in Settings')
  return row
}

/** Serves the fixed models.dev catalog the e2e routed, so model pickers never depend on the live one. */
function serveCatalog(): void {
  globalThis.fetch = fetchStub(async (input) => {
    if (String(input) !== 'https://models.dev/api.json') throw new Error(`Unexpected ${input}`)
    return Response.json({
      openrouter: {
        models: {
          'test/catalog-model': {
            name: CATALOG_ONLY_MODEL,
            tool_call: true,
            attachment: true,
            release_date: '2026-01-01',
            modalities: { output: ['text'] },
            limit: { output: 16_384 }
          }
        }
      }
    })
  })
}

test('OpenRouter accepts a custom model ID from Settings', async () => {
  serveCatalog()
  chat = await mountChat()
  const customModel = 'meta-llama/llama-3.3-70b-instruct'
  const settings = await openModelSettings(chat)
  await click(settings, designModelRow())
  const modelID = await waitFor(settings, () =>
    document.querySelector<HTMLElement>('[aria-label="Model ID"]')
  )
  await openPopup(settings, modelID)
  // The catalog replaces the fallback list once it loads; pick only after it has settled.
  await waitFor(settings, () =>
    optionTexts(document.body).some((text) => text.startsWith(CATALOG_ONLY_MODEL))
  )
  for (const type of ['pointerdown', 'pointerup', 'click'])
    popupEntry('option', 'Custom model…').dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' })
    )
  await settleFully(settings)
  await fill(settings, testId('provider-settings-custom-model') as HTMLInputElement, customModel)
  await click(settings, button(document.body, 'Save model'))
  await closeSettings(settings)
  await settleFully(chat)

  expect(profileTrigger(chat).textContent).toContain('Claude Sonnet')
  expect(aiModelSettings.value.models.map((profile) => profile.customModelID)).toContain(
    customModel
  )
  settings.unmount()
})

test('Get API key links to the provider key page', async () => {
  chat = await mountChat()
  const settings = await openModelSettings(chat)
  await click(settings, designModelRow())

  const link = [...document.querySelectorAll('a')].find(
    (candidate) => candidate.textContent?.trim() === 'Get API key'
  )
  expect(link?.getAttribute('href')).toBe('https://openrouter.ai/keys')
  settings.unmount()
})

/** OpenRouter refusing every key but `validKey`, and answering that one with a streamed reply. */
function routeOpenRouterKey(validKey: string): string[] {
  const keys: string[] = []
  const chunk = (delta: object, finish: string | null) =>
    `data: ${JSON.stringify({
      id: 'key-test',
      object: 'chat.completion.chunk',
      created: 0,
      model: 'test/model',
      choices: [{ index: 0, delta, finish_reason: finish }]
    })}\n\n`
  globalThis.fetch = fetchStub(async (input, init) => {
    if (String(input) !== 'https://openrouter.ai/api/v1/chat/completions')
      return new Response('{}', { status: 404 })
    const key = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? ''
    keys.push(key)
    if (key !== validKey) {
      return Response.json({ error: { message: 'User not found.', code: 401 } }, { status: 401 })
    }
    return new Response(
      chunk({ role: 'assistant', content: 'Hello again' }, null) +
        chunk({}, 'stop') +
        'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } }
    )
  })
  return keys
}

test('a key replaced in Settings is used when asking again', async () => {
  const keys = routeOpenRouterKey('sk-or-valid')
  chat = await mountChat({ configured: false })
  await configureChat('sk-or-expired')
  // The real transport asks OpenRouter, not the mock.
  overrideDocumentChatTransports(null)
  // The field takes no Enter until the conversation history has loaded.
  await waitFor(chat, () => chat?.root.querySelector('.cm-content:not([aria-disabled])'))

  await submitComposer(chat, 'Say hello')
  const failed = await waitFor(chat, () => toast.toasts.value.find((entry) => entry.action))
  expect(failed.action?.label).toBe('Open settings')
  failed.action?.run(failed.id)
  expect(settingsDialogOpen.value).toBe(true)
  const settings = await openSettings('ai', chat.store)
  await click(settings, designModelRow())
  await fill(settings, testId('provider-settings-api-key') as HTMLInputElement, 'sk-or-valid')
  await click(settings, button(document.body, 'Save model'))
  await closeSettings(settings)
  await settleFully(chat)

  const assistant = allByTestId(chat.root, 'chat-message-assistant').at(-1)
  assistant?.querySelector<HTMLElement>('[data-test-id="chat-regenerate"]')?.click()
  await waitFor(chat, () =>
    allByTestId(chat?.root ?? document.body, 'chat-message-assistant')
      .at(-1)
      ?.textContent?.includes('Hello again')
  )
  expect(keys).toEqual(['sk-or-expired', 'sk-or-valid'])
  // The failure's notice goes once the request is asked again.
  expect(toast.toasts.value).toHaveLength(0)
  settings.unmount()
})
