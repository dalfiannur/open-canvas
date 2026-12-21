import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { settingsDialogOpen } from '@/app/settings/dialog'
import { toast } from '@/app/shell/ui'

import {
  allByTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat-panel'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { clearToasts } from '#tests/helpers/toasts'

beforeAll(installDom)
afterAll(uninstallDom)

let chat: MountedChat | undefined
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
  settingsDialogOpen.value = false
  clearToasts()
})

const assistants = (panel: MountedChat) => allByTestId(panel.root, 'chat-message-assistant')
const users = (panel: MountedChat) => allByTestId(panel.root, 'chat-message-user')
const lastAssistant = (panel: MountedChat): HTMLElement | undefined => assistants(panel).at(-1)

/** An element's accessible name: its label, or its content, where an image reads as its label. */
function accessibleName(element: Element): string {
  const label = element.getAttribute('aria-label')
  if (label !== null) return label
  return [...element.childNodes]
    .map((child) => (child instanceof Element ? accessibleName(child) : (child.textContent ?? '')))
    .join(' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
}

/** The buttons of `root` whose accessible name is `name`. */
function buttonsNamed(root: ParentNode, name: string | RegExp): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('button')].filter((candidate) => {
    const label = accessibleName(candidate)
    return typeof name === 'string' ? label === name : name.test(label)
  })
}

async function reply(panel: MountedChat, text: string, count: number): Promise<void> {
  await submitComposer(panel, text)
  await waitFor(panel, () => assistants(panel).length === count)
}

test('assistant responds', async () => {
  chat = await mountChat()
  await reply(chat, 'Hello there', 1)
  await waitFor(chat, () =>
    lastAssistant(chat as MountedChat)?.textContent?.includes('mock response')
  )
})

test('reasoning and response copy actions render', async () => {
  chat = await mountChat()
  await submitComposer(chat, 'Show reasoning')

  // Reasoning that streamed in this session reports how long the model thought.
  const panel = chat
  const [reasoning] = await waitFor(panel, () => {
    const found = buttonsNamed(lastAssistant(panel) ?? panel.root, /^Thought for \d+s$/)
    return found.length > 0 && found
  })
  expect(reasoning?.getAttribute('data-state')).toBe('closed')
  reasoning?.click()
  await chat.settle()
  expect(reasoning?.getAttribute('data-state')).toBe('open')
  const content = lastAssistant(chat)?.querySelector('[data-slot="chat-reasoning-content"]')
  expect(content).not.toBeNull()
  await waitFor(chat, () => content?.hasAttribute('hidden') === false)
  await waitFor(
    chat,
    () => buttonsNamed(lastAssistant(panel) ?? panel.root, 'Copy response').length
  )
})

test('multipart assistant messages expose one copy action', async () => {
  chat = await mountChat()
  await submitComposer(chat, 'Show multiple parts')
  const panel = chat
  await waitFor(panel, () => lastAssistant(panel)?.textContent?.includes('Second'))
  expect(buttonsNamed(lastAssistant(panel) ?? panel.root, 'Copy response')).toHaveLength(1)
})

test('tool calls render their result', async () => {
  chat = await mountChat()
  await submitComposer(chat, 'Create a frame')
  const panel = chat
  // The status icon's label leads the call's accessible name.
  await waitFor(
    panel,
    () => buttonsNamed(lastAssistant(panel) ?? panel.root, /^Done Create Shape\b/).length
  )
  expect(lastAssistant(panel)?.textContent).toContain('Created a frame')
})

test('authentication errors explain the cause and link to Settings', async () => {
  chat = await mountChat()
  await submitComposer(chat, 'Trigger expired key error')

  const failure = await waitFor(chat, () => toast.toasts.value[0])
  expect(failure.message).toBe(
    'Your provider API key is invalid or expired. Replace it in Settings.'
  )
  expect(toast.toasts.value).toHaveLength(1)
  expect(failure.action?.label).toBe('Open settings')
  failure.action?.run(failure.id)
  expect(settingsDialogOpen.value).toBe(true)
})

test('transport errors show a safe localized toast', async () => {
  chat = await mountChat()
  await submitComposer(chat, 'Trigger missing agent error')
  await waitFor(chat, () =>
    toast.toasts.value.some(
      (entry) =>
        entry.message === 'The model request failed. Check the provider settings and try again.'
    )
  )
})

test('a request that failed before any reply can be retried', async () => {
  chat = await mountChat()
  const panel = chat
  await reply(panel, 'Hello there', 1)
  await waitFor(panel, () => lastAssistant(panel)?.textContent?.includes('mock response'))
  await submitComposer(panel, 'Flaky request')

  const failure = await waitFor(panel, () => toast.toasts.value.find((entry) => entry.action))
  expect(failure.action?.label).toBe('Retry')
  // The failed request offers the retry; the earlier reply does not offer to regenerate itself.
  const retry = await waitFor(panel, () =>
    users(panel).at(-1)?.querySelector<HTMLElement>('[data-test-id="chat-retry"]')
  )
  expect(allByTestId(panel.root, 'chat-regenerate')).toHaveLength(0)

  retry.click()
  await waitFor(panel, () => lastAssistant(panel)?.textContent?.includes('Flaky request'))
  expect(users(panel)).toHaveLength(2)
  expect(assistants(panel)).toHaveLength(2)
  expect(assistants(panel)[0]?.textContent).toContain('Hello there')
  expect(allByTestId(panel.root, 'chat-retry')).toHaveLength(0)
  await waitFor(panel, () =>
    lastAssistant(panel)?.querySelector('[data-test-id="chat-regenerate"]')
  )
})
