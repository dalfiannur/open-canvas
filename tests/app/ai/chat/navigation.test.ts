import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { computed } from 'vue'

import { propertiesTab } from '@/app/ai/chat/panel'
import { replaceAIModelSettings } from '@/app/ai/models'
import { settingsDialogOpen, settingsDialogSection } from '@/app/settings/dialog'
import { createKeyboardActions } from '@/app/shell/keyboard/actions'
import { appShortcuts } from '@/app/shell/keyboard/registry'
import ChatPanel from '@/components/chat/ChatPanel.vue'

import { freshInstallModelSettings } from '#tests/helpers/ai/settings'
import { byTestId } from '#tests/helpers/components/chat-panel'
import { chooseOption, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  closeSettings,
  fieldLabelled,
  click,
  fill,
  maybeTestId,
  openSettings,
  testId
} from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(uninstallDom)
beforeEach(() => {
  replaceAIModelSettings(freshInstallModelSettings())
  propertiesTab.value = 'design'
})

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  settingsDialogOpen.value = false
  settingsDialogSection.value = 'general'
})

async function mountChatTab(): Promise<MountedComponent> {
  mounted = await mountInStore(ChatPanel)
  await settleFully(mounted)
  return mounted
}

test('⌘J switches between Design and AI', async () => {
  const panel = await mountChatTab()
  expect(propertiesTab.value).toBe('design')

  // The key the app binds to the AI panel runs the action it binds to it.
  const shortcut = appShortcuts({
    store: panel.store,
    actions: createKeyboardActions({ store: panel.store, isMobile: computed(() => false) }),
    openFileDialog: () => undefined,
    closeActiveTab: () => undefined,
    createTab: () => undefined,
    openNewFileTab: () => undefined,
    switchAdjacentTab: () => undefined
  }).find((candidate) => candidate.id === 'toggle-ai')
  expect(shortcut?.keys).toBe('Mod+J')

  shortcut?.run(new KeyboardEvent('keydown', { key: 'j', metaKey: true }))
  expect(propertiesTab.value).toBe('ai')
  shortcut?.run(new KeyboardEvent('keydown', { key: 'j', metaKey: true }))
  expect(propertiesTab.value).toBe('design')
})

test('AI tab directs provider setup to unified settings', async () => {
  const panel = await mountChatTab()
  propertiesTab.value = 'ai'
  await settleFully(panel)

  expect(panel.root.textContent).toContain('Connect an AI provider to start chatting.')
  expect(byTestId(panel.root, 'provider-setup-open-settings')).toBeDefined()
  expect(maybeTestId('provider-settings-api-key')).toBeNull()
})

test('saving an API key in Settings opens the chat interface', async () => {
  const panel = await mountChatTab()
  propertiesTab.value = 'ai'
  await settleFully(panel)
  expect(byTestId(panel.root, 'chat-input')).toBeUndefined()

  byTestId(panel.root, 'provider-setup-open-settings')?.click()
  expect(settingsDialogOpen.value).toBe(true)
  expect(settingsDialogSection.value).toBe('ai')
  const settings = await openSettings('ai', panel.store)
  expect(testId('app-settings-dialog')).toBeDefined()
  await click(settings, document.querySelector<HTMLElement>('[data-model-id]') as HTMLElement)
  await chooseOption(settings, testId('settings-model-provider'), 'OpenRouter')
  await fill(settings, fieldLabelled('Name'), 'Claude Sonnet')
  await fill(
    settings,
    testId('provider-settings-api-key') as HTMLInputElement,
    'sk-or-test-key-12345'
  )
  await click(settings, button(document, 'Save model'))
  await closeSettings(settings)
  await settleFully(panel)

  expect(byTestId(panel.root, 'chat-input')).toBeDefined()
  expect(panel.root.textContent).toContain('Describe what you want to create or change.')
  settings.unmount()
})
