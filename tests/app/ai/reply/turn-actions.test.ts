import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { overrideDocumentChatTransports } from '@/app/ai/chat/document'
import { chatDocumentId } from '@/app/ai/chat/history/document'
import { createConversationStore } from '@/app/ai/chat/history/idb'
import { undoOf } from '@/app/ai/chat/metadata'
import type { EditorStore } from '@/app/editor/session'

import {
  allByTestId,
  byTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat-panel'
import { installScriptedToolLoop, storeWithCanvas } from '#tests/helpers/components/chat-render-run'
import { settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let chat: MountedChat | undefined
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
  overrideDocumentChatTransports(null)
})

const cardCount = (store: EditorStore) =>
  [...store.graph.nodes.values()].filter((node) => node.name === 'Card').length

const assistantMessages = (panel: MountedChat) => allByTestId(panel.root, 'chat-message-assistant')

function click(panel: MountedChat, testId: string) {
  expectDefined(
    byTestId(expectDefined(assistantMessages(panel).at(-1), 'reply'), testId),
    testId
  ).click()
}

test('reverting a reply undoes its edits, marks it, saves the chat, and tells the model', async () => {
  const store = await storeWithCanvas()
  const panel = await mountChat({ store })
  chat = panel
  const model = installScriptedToolLoop(store)

  await submitComposer(panel, 'Add a card')
  await waitFor(panel, () => assistantMessages(panel).at(-1)?.textContent?.includes('Done'))
  expect(cardCount(store)).toBe(1)

  const content = () =>
    expectDefined(
      assistantMessages(panel).at(-1)?.querySelector('[data-slot="chat-reply-content"]'),
      'reply content'
    )
  click(panel, 'chat-revert-turn')
  await waitFor(panel, () => content().getAttribute('data-reverted') === 'true')
  expect(cardCount(store)).toBe(0)

  // Restore redoes the edits, then reverting again leaves the reply marked.
  click(panel, 'chat-restore-turn')
  await waitFor(panel, () => content().getAttribute('data-reverted') === 'false')
  expect(cardCount(store)).toBe(1)
  click(panel, 'chat-revert-turn')
  await waitFor(panel, () => content().getAttribute('data-reverted') === 'true')
  expect(cardCount(store)).toBe(0)

  await submitComposer(panel, 'Try something else')
  await waitFor(panel, () => assistantMessages(panel).length === 2)
  await waitFor(panel, () => assistantMessages(panel).at(-1)?.textContent?.includes('Done'))
  // The note names the undone call by its tool.
  expect(model.lastRequest()).toContain('- render (')
  // The note is for the model only.
  expect(allByTestId(panel.root, 'chat-message-user').at(-1)?.textContent?.trim()).toBe(
    'Try something else'
  )
  // The second reply's edits closed Redo, so the first reply is marked instead.
  const marked = () =>
    assistantMessages(panel)[0]?.querySelector('[data-slot="chat-turn-reverted"]') ?? null
  await waitFor(panel, marked)

  // The mark is stored with the conversation; reopened in another document, the reply shows it.
  // Conversations of other documents, such as those other files saved, are none of this test's.
  const conversations = createConversationStore()
  const stored = async () => {
    const [latest] = await conversations.list(chatDocumentId(store))
    const saved = latest ? await conversations.read(latest.id) : null
    return saved?.messages.some((entry) => (undoOf(entry.message)?.undone.length ?? 0) > 0)
  }
  let isStored = await stored()
  for (let attempt = 0; attempt < 400 && !isStored; attempt++) {
    await wait(20)
    isStored = await stored()
  }
  expect(isStored).toBe(true)

  unmountChat(panel)
  const reopened = await mountChat({ store: await storeWithCanvas() })
  chat = reopened
  button(reopened.root, 'Conversation history').click()
  await settleFully(reopened)
  button(document.body, 'All documents').click()
  await settleFully(reopened)
  expectDefined(
    [...document.body.querySelectorAll('button')].find((entry) =>
      entry.textContent?.includes('Add a card')
    ),
    'saved conversation'
  ).click()
  await waitFor(reopened, () =>
    assistantMessages(reopened)[0]?.querySelector('[data-slot="chat-turn-reverted"]')
  )
})
