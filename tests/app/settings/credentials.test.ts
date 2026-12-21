import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { toRaw } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { AIModelSettings } from '@/app/ai/models'
import { aiModelSettings } from '@/app/ai/models/store'
import {
  disabledMCPTools,
  mcpAuthenticationEnabled,
  setMCPToolDescriptors
} from '@/app/automation/mcp/preferences'
import { mcpConnectionSettings } from '@/app/integrations/mcp'
import { writeStoragePreference } from '@/app/integrations/storage'

import { chooseOption, openPopup, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  click,
  closeSettings,
  controlNamed,
  controlsNamed,
  fieldLabelled,
  fill,
  findButton,
  pressButton,
  typeInField,
  installStorage,
  openSettings,
  resetSettingsState,
  settleUntil,
  storedValues,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'
import { disableLocalMCP, enableLocalMCP } from '#tests/helpers/components/settings-mcp'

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
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  for (const restore of restores) restore()
  restores = []
  mcpConnectionSettings.value = structuredClone(initialConnections)
  // The connection the storage test saved belongs to that test.
  for (const field of ['endpoint', 'bucket', 'region'] as const)
    writeStoragePreference('s3-compatible', field, '')
  aiModelSettings.value = structuredClone(initialModels)
  resetSettingsState()
})

test('storage settings keep secrets behind the credential manager', async () => {
  const panel = await openSettings('storage')
  mounted = panel
  await pressButton(panel, /S3 bucket/)
  await typeInField(panel, 'Endpoint', 'https://s3.example.com')
  await typeInField(panel, 'Bucket', 'designs')
  expect(findButton('Copy CORS JSON')).toBeUndefined()
  await typeInField(panel, 'Secret access key', 'storage-secret')
  await pressButton(panel, 'Save')
  await pressButton(panel, /S3 bucket/)
  const secret = fieldLabelled('Secret access key')
  expect(secret.value).toBe('')
  expect(secret.getAttribute('placeholder')).toMatch(/Key saved/)
  expect(storedValues().some((value) => value.includes('storage-secret'))).toBe(false)
  await pressButton(panel, 'Clear')
  await pressButton(panel, 'Cancel')
  await pressButton(panel, /S3 bucket/)
  expect(fieldLabelled('Secret access key').getAttribute('placeholder')).toMatch(/Key saved/)
  await pressButton(panel, 'Clear')
  await pressButton(panel, 'Save')
  await closeSettings(panel)

  // Settings opened again finds the endpoint kept and the secret gone.
  panel.unmount()
  mounted = await openSettings('storage')
  await pressButton(mounted, /S3 bucket/)
  expect(fieldLabelled('Endpoint').value).toBe('https://s3.example.com')
  expect(fieldLabelled('Secret access key').getAttribute('placeholder') ?? '').not.toMatch(
    /Key saved/
  )
})

/** The inputs whose placeholder says a key is saved. */
function savedKeyFields(): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>('input')].filter((input) =>
    /Key saved/.test(input.placeholder)
  )
}

test('MCP connections keep bearer tokens out of ordinary settings', async () => {
  const panel = await openSettings('mcp')
  mounted = panel
  const dialog = testId('app-settings-dialog')
  await pressButton(panel, 'Add connection')
  await typeInField(panel, 'Connection name', 'GitHub')
  await typeInField(panel, 'MCP server URL', 'http://example.com/mcp')
  await pressButton(panel, 'Save')
  expect(fieldLabelled('MCP server URL').getAttribute('aria-invalid')).toBe('true')

  await typeInField(panel, 'MCP server URL', 'https://example.com/mcp')
  await click(panel, controlNamed('switch', 'Enable in the AI chat'))
  await click(panel, controlNamed('switch', 'Use bearer authentication'))
  await typeInField(panel, 'Bearer token', 'secret-mcp-token')
  await pressButton(panel, 'Save')

  expect(dialog.textContent).toContain('GitHub')
  expect(dialog.textContent).toContain('Enabled')
  expect(dialog.textContent).not.toContain('secret-mcp-token')
  await closeSettings(panel)

  // Settings opened again lists the connection, and its token is still saved.
  panel.unmount()
  mounted = await openSettings('mcp')
  const reopened = testId('app-settings-dialog')
  expect(reopened.textContent).toContain('https://example.com/mcp')
  expect(reopened.textContent).toContain('Enabled')
  await pressButton(mounted, /GitHub/)
  expect(savedKeyFields()).toHaveLength(1)
  await pressButton(mounted, 'Clear')
  await pressButton(mounted, 'Cancel')
  await pressButton(mounted, /GitHub/)
  expect(savedKeyFields()).toHaveLength(1)
  await pressButton(mounted, 'Clear')
  await pressButton(mounted, 'Save')
  await pressButton(mounted, /GitHub/)
  expect(savedKeyFields()).toHaveLength(0)
  await pressButton(mounted, 'Delete connection')
  const confirmation = expectDefined(
    document.querySelector<HTMLElement>('[role=alertdialog]'),
    'confirmation'
  )
  expect(confirmation.textContent).toContain('remove its saved bearer token')
  expectDefined(findButton('Delete connection', confirmation)).click()
  await settleUntil(mounted, () =>
    testId('app-settings-dialog').textContent.includes('No external MCP connections configured')
  )
  expect(testId('app-settings-dialog').textContent).toContain(
    'No external MCP connections configured'
  )
})

/** Adds a model on `provider` from the AI page, naming it and choosing the provider's first model. */
async function addModel(panel: MountedComponent, provider: string, name: string): Promise<void> {
  testId('settings-add-model').click()
  await settleFully(panel)
  expectDefined(document.querySelector<HTMLElement>(`[data-provider=${provider}]`)).click()
  await settleFully(panel)
  await typeInField(panel, 'Name', name)
  await openPopup(panel, fieldLabelled<HTMLElement>('Model ID'))
  expectDefined(document.querySelector<HTMLElement>('[role=option]')).click()
  await settleFully(panel)
  await pressButton(panel, 'Save model')
}

test('model library keeps reusable profiles and role assignments', async () => {
  const panel = await openSettings('ai')
  mounted = panel
  await addModel(panel, 'google', 'Second model')

  testId('settings-add-model').click()
  await settleFully(panel)
  // The chooser marks the provider the saved model runs on.
  expect(document.querySelector('[data-provider=google]')?.hasAttribute('data-set-up')).toBe(true)
  expect(document.querySelector('[data-provider=openrouter]')?.hasAttribute('data-set-up')).toBe(
    false
  )
  expectDefined(document.querySelector<HTMLElement>('[data-provider=openrouter]')).click()
  await settleFully(panel)
  await typeInField(panel, 'Name', 'Vision model')
  await openPopup(panel, fieldLabelled<HTMLElement>('Model ID'))
  expectDefined(document.querySelector<HTMLElement>('[role=option]')).click()
  await settleFully(panel)
  await pressButton(panel, 'Save model')

  await chooseOption(panel, testId('settings-model-assignment-design'), 'Second model')
  await chooseOption(panel, testId('settings-model-assignment-vision'), 'Vision model')
  await closeSettings(panel)

  // Settings opened again shows the library and its assignments.
  panel.unmount()
  mounted = await openSettings('ai')
  expect(testId('settings-model-list').textContent).toContain('Second model')
  expect(testId('settings-model-list').textContent).toContain('Vision model')
  expect(testId('settings-model-assignment-design').textContent).toContain('Second model')
  expect(testId('settings-model-assignment-vision').textContent).toContain('Vision model')
})

test('MCP automation settings filter and persist tool availability', async () => {
  enableLocalMCP()
  restores.push(disableLocalMCP)
  // What the running server's health answer lists.
  setMCPToolDescriptors([
    {
      name: 'create_shape',
      description: 'Create a shape',
      effect: 'write',
      availability: 'default',
      capabilities: ['document:write'],
      enabled: true
    },
    {
      name: 'get_page_tree',
      description: 'Inspect the page',
      effect: 'read',
      availability: 'default',
      capabilities: ['document:read'],
      enabled: true
    }
  ])
  restores.push(() => {
    setMCPToolDescriptors([])
    mcpAuthenticationEnabled.value = true
    disabledMCPTools.value = []
  })
  const panel = await openSettings('mcp')
  mounted = panel

  expect(testId('settings-mcp-authentication').getAttribute('data-state')).toBe('checked')
  await click(panel, testId('settings-mcp-authentication'))
  // Settings opened again finds the choice kept.
  panel.unmount()
  mounted = await openSettings('mcp')
  expect(testId('settings-mcp-authentication').getAttribute('data-state')).toBe('unchecked')
  await click(mounted, testId('settings-mcp-authentication'))

  await click(mounted, testId('settings-mcp-tool-access'))
  const search = fieldLabelled('Search tools')
  await fill(mounted, search, 'create_shape')
  expect(search.value).toBe('create_shape')
  const createShape = () => controlNamed('switch', 'create_shape')
  expect(createShape()).toBeDefined()
  expect(controlsNamed('switch', 'get_page_tree')).toHaveLength(0)

  await click(mounted, createShape())
  mounted.unmount()
  mounted = await openSettings('mcp')
  await click(mounted, testId('settings-mcp-tool-access'))
  expect(createShape().getAttribute('data-state')).toBe('unchecked')

  await pressButton(mounted, 'Reset to default')
  expect(createShape().getAttribute('data-state')).toBe('checked')
})
