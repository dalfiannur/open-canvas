import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { toRaw } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'
import { setLocale } from '@open-pencil/vue/i18n'

import * as models from '@/app/ai/models'
import type { AIModelSettings } from '@/app/ai/models'
import { aiModelSettings } from '@/app/ai/models/store'
import { mcpConnectionSettings } from '@/app/integrations/mcp'
import { appCredentialServices } from '@/app/settings/credentials/app'

import {
  chooseOption,
  openPopup,
  settleFully,
  typeIntoInput,
  wait
} from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  accessibleDescription,
  controlNamed,
  click,
  fieldLabelled,
  findButton,
  installStorage,
  openSettings,
  openSettingsSection,
  pageText,
  pressButton,
  resetSettingsState,
  stubFetch,
  testId,
  typeInField,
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

const initialModels: AIModelSettings = structuredClone(toRaw(aiModelSettings.value))
const initialConnections = structuredClone(toRaw(mcpConnectionSettings.value))
let mounted: MountedComponent | undefined
let restores: (() => void)[] = []
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  for (const restore of restores) restore()
  restores = []
  mcpConnectionSettings.value = structuredClone(initialConnections)
  aiModelSettings.value = structuredClone(initialModels)
  setLocale('en')
  resetSettingsState()
})

/** Makes every credential write fail, as a locked-down credential store does, until restored. */
function failCredentialWrites(): void {
  const original = appCredentialServices.manager.set
  appCredentialServices.manager.set = async () => {
    throw new Error('Test credential write failure')
  }
  restores.push(() => {
    appCredentialServices.manager.set = original
  })
}

const SAVE_FAILED = 'Could not save these changes. Check the settings and try again.'
const PARTIAL_SAVE = 'Some changes may already be saved. Review the settings and try again.'

function editorInvalidFields(): HTMLElement[] {
  return [...testId('settings-model-editor').querySelectorAll<HTMLElement>('[aria-invalid=true]')]
}

test('model Save and Test explain missing fields and focus the first error', async () => {
  const panel = await openSettings('ai')
  mounted = panel
  testId('settings-add-model').click()
  await settleFully(panel)
  expectDefined(document.querySelector<HTMLElement>('[data-provider=openrouter]')).click()
  await settleFully(panel)
  const editor = testId('settings-model-editor')
  const name = fieldLabelled('Name', editor)
  expect(editorInvalidFields()).toHaveLength(0)
  name.focus()
  typeIntoInput(name, '')
  name.blur()
  await settleFully(panel)
  expect(name.getAttribute('aria-invalid')).toBe('true')
  expect(editorInvalidFields()).toHaveLength(1)
  expect(findButton('Save model')?.disabled).toBe(false)
  await pressButton(panel, 'Save model')
  expect(document.activeElement === name).toBe(true)
  expect(name.getAttribute('aria-invalid')).toBe('true')
  expect(accessibleDescription(name)).toMatch(/^This field is required\./)
  expect(editor.querySelector('[role=alert]')).not.toBeNull()
  await typeInField(panel, 'Name', 'My model')
  expect(name.getAttribute('aria-invalid')).toBe('false')
  const testConnection = testId('provider-test-connection')
  expect(testConnection.hasAttribute('disabled')).toBe(false)
  testConnection.click()
  await settleFully(panel)
  expect(document.activeElement === editorInvalidFields()[0]).toBe(true)
})

test('storage validates preferences and test credentials without saving', async () => {
  const panel = await openSettings('storage')
  mounted = panel
  const hint = 'Configure the connection before opening the workspace.'
  expect(pageText()).toContain(hint)
  await pressButton(panel, /S3 bucket/)
  await pressButton(panel, 'Save')
  const endpoint = fieldLabelled('Endpoint')
  expect(document.activeElement === endpoint).toBe(true)
  expect(endpoint.getAttribute('aria-invalid')).toBe('true')
  await typeInField(panel, 'Endpoint', 'https://example.com')
  await typeInField(panel, 'Bucket', 'designs')
  expect(endpoint.getAttribute('aria-invalid')).toBe('false')
  testId('settings-storage-test').click()
  await settleFully(panel)
  const key = fieldLabelled('Access key ID')
  expect(document.activeElement === key).toBe(true)
  expect(key.getAttribute('aria-invalid')).toBe('true')
  expect(accessibleDescription(key)).toBe('This field is required.')
  await pressButton(panel, 'Cancel')
  expect(pageText()).toContain(hint)
})

test('media explains optional keys and preserves input after a failed save', async () => {
  const panel = await openSettings('services')
  mounted = panel
  await pressButton(panel, /Pexels/)
  const key = fieldLabelled('API key')
  const link = [...document.querySelectorAll<HTMLAnchorElement>('a')].find(
    (anchor) => anchor.textContent?.trim() === 'Get API key'
  )
  expect(link?.getAttribute('href')).toBe('https://www.pexels.com/api/')
  expect(accessibleDescription(key)).toBe('Optional. Add a key to enable this service.')
  await typeInField(panel, 'API key', 'test-only-replacement')
  failCredentialWrites()
  await pressButton(panel, 'Save')
  expect(key.value).toBe('test-only-replacement')
  expect(key.getAttribute('aria-invalid')).not.toBe('true')
  const alert = controlNamed('alert', SAVE_FAILED)
  expect(alert).toBeDefined()
  expect(accessibleDescription(key)).toBe('Optional. Add a key to enable this service.')
  expect(findButton('Save')?.disabled).toBe(false)
  restores.pop()?.()
  await pressButton(panel, 'Save')
  expect(findButton(/Pexels/)).toBeDefined()
})

test('Test connection tries the photo key typed against the service and says what it answered', async () => {
  const fetchStub = stubFetch((request) =>
    request.headers.get('authorization') === 'Client-ID working-key'
      ? Response.json([])
      : new Response('OAuth error: The access token is invalid', { status: 401 })
  )
  restores.push(fetchStub.restore)
  const panel = await openSettings('services')
  mounted = panel
  await pressButton(panel, /Unsplash/)
  const result = () =>
    document.querySelector<HTMLElement>('[data-test-id=provider-test-connection-result]')

  await pressButton(panel, 'Test connection')
  expect(result()?.textContent?.trim()).toBe('Enter an API key before testing.')
  await typeInField(panel, 'Access key', 'secret-key')
  expect(result()).toBeNull()
  await pressButton(panel, 'Test connection')
  expect(result()?.textContent?.trim()).toBe(
    'Unsplash refused this key. Paste your app’s Access Key, not its Secret key.'
  )
  await typeInField(panel, 'Access key', 'working-key')
  await pressButton(panel, 'Test connection')
  expect(result()?.textContent?.trim()).toBe('Unsplash accepted this key.')
  expect(result()?.getAttribute('data-tone')).toBe('success')
})

test('MCP requires a token only for enabled bearer connections and preserves failed saves', async () => {
  const panel = await openSettings('mcp')
  mounted = panel
  await pressButton(panel, 'Add connection')
  await typeInField(panel, 'Connection name', 'Test server')
  await typeInField(panel, 'MCP server URL', 'https://example.com/mcp')
  await click(panel, controlNamed('switch', 'Enable in the AI chat'))
  await click(panel, controlNamed('switch', 'Use bearer authentication'))
  const key = fieldLabelled('Bearer token')
  await pressButton(panel, 'Save')
  expect(document.activeElement === key).toBe(true)
  expect(key.getAttribute('aria-invalid')).toBe('true')
  await typeInField(panel, 'Bearer token', 'test-only-replacement')
  expect(key.getAttribute('aria-invalid')).toBe('false')
  failCredentialWrites()
  await pressButton(panel, 'Save')
  expect(pageText()).toContain(SAVE_FAILED)
  expect(key.value).toBe('test-only-replacement')
  // Says why, not only that the save failed.
  expect(pageText()).toContain('Test credential write failure')
  expect(pageText()).toContain(PARTIAL_SAVE)
  expect(findButton('Save')?.disabled).toBe(false)
})

test('a partial model save is explained and retry does not duplicate the profile', async () => {
  const panel = await openSettings('ai')
  mounted = panel
  testId('settings-add-model').click()
  await settleFully(panel)
  expectDefined(document.querySelector<HTMLElement>('[data-provider=google]')).click()
  await settleFully(panel)
  await typeInField(panel, 'Name', 'Partial model')
  await chooseOptionFirst(panel)
  typeIntoInput(testId('provider-settings-api-key') as HTMLInputElement, 'test-only-key')
  await panel.settle()
  failCredentialWrites()
  await pressButton(panel, 'Save model')
  expect(pageText()).toContain(PARTIAL_SAVE)
  expect((testId('provider-settings-api-key') as HTMLInputElement).value).toBe('test-only-key')
  restores.pop()?.()
  await pressButton(panel, 'Save model')
  const saved = [...document.querySelectorAll<HTMLElement>('[data-model-id]')].filter((row) =>
    row.textContent?.includes('Partial model')
  )
  expect(saved).toHaveLength(1)
})

/** Opens the Model ID list and takes its first model. */
async function chooseOptionFirst(panel: MountedComponent): Promise<void> {
  await openPopup(panel, fieldLabelled<HTMLElement>('Model ID'))
  expectDefined(document.querySelector<HTMLElement>('[role=option]')).click()
  await settleFully(panel)
}

test('the sole design-capable profile cannot be deleted even with other profiles present', async () => {
  const design = models.resolveAIModelRole('design')
  if (!design) throw new Error('Missing Design profile')
  const draft = models.createModelProfileDraft()
  draft.name = 'Text only'
  draft.providerID = 'google'
  draft.customModelID = 'text-only'
  draft.capabilities = []
  models.saveModelProfileDraft(draft)
  const panel = await openSettings('ai')
  mounted = panel
  expectDefined(
    document.querySelector<HTMLElement>(`[data-model-id="${design.profile.id}"]`)
  ).click()
  await settleFully(panel)
  expect(findButton('Save model')).toBeDefined()
  expect(findButton('Delete model')).toBeUndefined()
})

test('MCP field feedback is translated after switching the locale', async () => {
  const panel = await openSettings('general')
  mounted = panel
  await chooseOption(panel, testId('settings-language'), 'Русский')
  await openSettingsSection(panel, 'mcp')
  await pressButton(panel, 'Добавить подключение')
  await pressButton(panel, 'Сохранить')
  const name = fieldLabelled('Название подключения')
  expect(document.activeElement === name).toBe(true)
  expect(accessibleDescription(name)).toMatch(/Это поле обязательно\./)
  await typeInField(panel, 'Название подключения', 'Мой сервер')
  expect(name.getAttribute('aria-invalid')).toBe('false')
  const url = fieldLabelled('URL сервера MCP')
  typeIntoInput(url, 'http://example.com/mcp')
  url.blur()
  await settleFully(panel)
  expect(accessibleDescription(url)).toMatch(/Используйте HTTPS/)
  expect(pageText()).not.toContain('This field is required.')
})
