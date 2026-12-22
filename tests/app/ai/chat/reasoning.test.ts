import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'

import { overrideDocumentChatTransports } from '@/app/ai/chat/document'
import { settingsDialogOpen } from '@/app/settings/dialog'
import { appPreferences, parseAppPreferences } from '@/app/settings/preferences/store'

import {
  allByTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { chooseOption, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { closeSettings, openSettings } from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(uninstallDom)

let chat: MountedChat | undefined
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
  appPreferences.value = parseAppPreferences({})
})

function displaySelect(): HTMLElement {
  const select = document.querySelector<HTMLElement>('[aria-label="Reasoning display"]')
  if (!select) throw new Error('No Reasoning display setting')
  return select
}

/** Chooses how reasoning shows in Settings, as a person does, and closes the window. */
async function chooseReasoningDisplay(panel: MountedChat, option: string): Promise<void> {
  const settings = await openSettings('ai', panel.store)
  await chooseOption(settings, displaySelect(), option)
  await closeSettings(settings)
  settings.unmount()
  await settleFully(panel)
}

/** Holds a reply's reasoning open until `finish` completes it, as a model that is still thinking does. */
function holdReasoning(): { finish(): void } {
  const finishers: Array<() => void> = []
  const transport: ChatTransport<UIMessage> = {
    async sendMessages() {
      return new ReadableStream<UIMessageChunk>({
        start(controller) {
          controller.enqueue({ type: 'start', messageId: crypto.randomUUID() })
          controller.enqueue({ type: 'reasoning-start', id: 'thinking' })
          controller.enqueue({
            type: 'reasoning-delta',
            id: 'thinking',
            delta: 'Inspecting the selected layout.'
          })
          finishers.push(() => {
            controller.enqueue({ type: 'reasoning-end', id: 'thinking' })
            controller.enqueue({ type: 'text-start', id: 'answer' })
            controller.enqueue({
              type: 'text-delta',
              id: 'answer',
              delta: 'Finished inspecting the layout.'
            })
            controller.enqueue({ type: 'text-end', id: 'answer' })
            controller.enqueue({ type: 'finish', finishReason: 'stop' })
            controller.close()
          })
        }
      })
    },
    async reconnectToStream() {
      return null
    }
  }
  overrideDocumentChatTransports(() => transport)
  return { finish: () => finishers.splice(0).forEach((finish) => finish()) }
}

const triggers = (panel: MountedChat) => [
  ...panel.root.querySelectorAll<HTMLElement>('[data-slot="chat-reasoning-trigger"]')
]
const lastTrigger = (panel: MountedChat): HTMLElement | undefined => triggers(panel).at(-1)
const expanded = (panel: MountedChat) => lastTrigger(panel)?.getAttribute('aria-expanded')

test('expand while thinking auto-collapses but preserves manual opening', async () => {
  chat = await mountChat()
  await chooseReasoningDisplay(chat, 'Expand while thinking')
  const reasoning = holdReasoning()
  await submitComposer(chat, 'Inspect the layout')
  await waitFor(chat, () => expanded(chat as MountedChat) === 'true')

  reasoning.finish()
  // The block closes a second after the reasoning ends.
  await waitFor(chat, () => expanded(chat as MountedChat) === 'false')
  await submitComposer(chat, 'Inspect it again')
  await waitFor(chat, () => triggers(chat as MountedChat).length === 2)
  expect(expanded(chat)).toBe('true')

  lastTrigger(chat)?.click()
  await chat.settle()
  lastTrigger(chat)?.click()
  await chat.settle()
  reasoning.finish()
  await waitFor(chat, () =>
    allByTestId(chat?.root ?? document.body, 'chat-message-assistant')
      .at(-1)
      ?.textContent?.includes('Finished inspecting')
  )
  // Past the time the auto-close takes, a block the person opened stays open.
  await wait(1500)
  expect(expanded(chat)).toBe('true')
}, 30_000)

test('reasoning preferences use AI settings and persist across reload', async () => {
  chat = await mountChat()
  let settings = await openSettings('ai', chat.store)
  expect(displaySelect().textContent).toContain('Collapsed by default')
  await chooseOption(settings, displaySelect(), 'Expanded by default')
  await closeSettings(settings)
  settings.unmount()
  await submitComposer(chat, 'Show your reasoning')
  await waitFor(chat, () => triggers(chat as MountedChat).length === 1)
  expect(expanded(chat)).toBe('true')
  lastTrigger(chat)?.click()
  await chat.settle()
  expect(expanded(chat)).toBe('false')
  await waitFor(chat, () =>
    chat?.root.querySelector('[data-slot="chat-reasoning-content"]')?.hasAttribute('hidden')
  )

  // A reload reads the stored preferences again.
  const saved = JSON.stringify(appPreferences.value)
  appPreferences.value = parseAppPreferences(JSON.parse(saved))
  settings = await openSettings('ai', chat.store)
  expect(displaySelect().textContent).toContain('Expanded by default')
  settings.unmount()
  settingsDialogOpen.value = false
})
