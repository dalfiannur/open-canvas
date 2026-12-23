import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import * as v from 'valibot'

import { setAPIKey } from '@/app/ai/chat/storage'

import {
  allByTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { openPopup, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { button, popupEntry } from '#tests/helpers/components/query'

let chat: MountedChat
beforeAll(installDom)
afterAll(uninstallDom)
beforeEach(async () => {
  chat = await mountChat()
})
afterEach(() => {
  unmountChat(chat)
  document.body.innerHTML = ''
})

function userMessages(): string[] {
  return allByTestId(chat.root, 'chat-message-user').map((message) => message.textContent ?? '')
}

async function converse(text: string): Promise<void> {
  const before = allByTestId(chat.root, 'chat-message-assistant').length
  await submitComposer(chat, text)
  await waitFor(chat, () => allByTestId(chat.root, 'chat-message-assistant').length > before)
  await waitFor(chat, () => !button(chat.root, 'New chat').disabled)
}

async function chooseAction(name: string): Promise<void> {
  // The menu is there once the conversation is saved.
  const actions = await waitFor(chat, () =>
    [...chat.root.querySelectorAll('button')].find(
      (candidate) => candidate.getAttribute('aria-label') === 'Conversation actions'
    )
  )
  await openPopup(chat, actions)
  popupEntry('menuitem', name).click()
  await settleFully(chat)
}

function confirmDialog(): HTMLElement | null {
  return (
    [...document.body.querySelectorAll<HTMLElement>('[role=alertdialog]')].find((dialog) =>
      dialog.textContent?.includes('Delete this conversation permanently?')
    ) ?? null
  )
}

test('deleting a conversation asks in a confirmation dialog', async () => {
  await converse('Conversation to keep')
  button(chat.root, 'New chat').click()
  await settleFully(chat)
  await waitFor(chat, () => !button(chat.root, 'New chat').disabled)
  await converse('Conversation to delete')

  await chooseAction('Delete')
  const dialog = await waitFor(chat, confirmDialog)
  expect(dialog.textContent).toContain('“Conversation to delete” and its messages are removed.')
  button(dialog, 'Cancel').click()
  await waitFor(chat, () => !confirmDialog())
  expect(userMessages().at(-1)).toContain('Conversation to delete')

  await chooseAction('Delete')
  button(await waitFor(chat, confirmDialog), 'Delete').click()
  await waitFor(chat, () => !confirmDialog())
  await waitFor(chat, () => userMessages().length === 0)

  // The conversation is gone from storage, not only from the panel.
  unmountChat(chat)
  await setAPIKey('')
  chat = await mountChat({ configured: false })
  // The trigger takes no press while the history loads, which this chat does not wait for.
  await waitFor(chat, () => {
    const trigger = button(chat.root, 'Conversation history')
    if (trigger.getAttribute('aria-expanded') === 'true') return true
    if (!trigger.disabled) trigger.click()
    return false
  })
  const all = await waitFor(chat, () =>
    [...document.body.querySelectorAll('button')].find(
      (candidate) => candidate.textContent?.trim() === 'All documents'
    )
  )
  all.click()
  // The history is read from storage after the list opens.
  const rows = await waitFor(chat, () => {
    const listed = [
      ...document.body.querySelectorAll('[aria-label="Conversation history"] button')
    ].map((row) => row.textContent ?? '')
    return listed.some((row) => row.includes('Conversation to keep')) && listed
  })
  expect(rows.some((row) => row.includes('Conversation to delete'))).toBe(false)
})

const traceSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    conversation: v.object({ id: v.string(), title: v.string() }),
    messages: v.array(
      v.object({ message: v.object({ role: v.string(), parts: v.array(v.unknown()) }) })
    ),
    events: v.array(v.object({ name: v.string(), sessionId: v.optional(v.string()) }))
  })
)

/** Longer than the page keeps its download link. */
const DOWNLOAD_LINK_WAIT_MS = 150

/** The file the page downloads while `act` runs. */
async function downloaded(act: () => Promise<void>) {
  const click = HTMLAnchorElement.prototype.click
  let saved: { name: string; url: string } | undefined
  HTMLAnchorElement.prototype.click = function capture(this: HTMLAnchorElement) {
    if (this.download) saved = { name: this.download, url: this.href }
    else click.call(this)
  }
  try {
    await act()
    await waitFor(chat, () => saved)
  } finally {
    HTMLAnchorElement.prototype.click = click
  }
  if (!saved) throw new Error('Nothing was downloaded')
  const text = await (await fetch(saved.url)).text()
  // The page removes its link a moment later, which must happen while its window still stands.
  await wait(DOWNLOAD_LINK_WAIT_MS)
  return { name: saved.name, text }
}

test('a conversation saves its raw trace with tool calls and run events', async () => {
  await converse('Create a frame')
  // The call's button is named by its state icon, then its title.
  await waitFor(chat, () =>
    [...(allByTestId(chat.root, 'chat-message-assistant').at(-1)?.querySelectorAll('button') ?? [])]
      .map((candidate) =>
        [...candidate.children]
          .map((part) => part.getAttribute('aria-label') ?? part.textContent?.trim())
          .join(' ')
      )
      .some((name) => /^Done Create Shape\b/.test(name))
  )

  const file = await downloaded(() => chooseAction('Save trace…'))

  const trace = v.parse(traceSchema, file.text)
  // Named after the conversation, as other exports are named after their layer or document.
  expect(file.name).toBe(`${trace.conversation.title} trace.json`)
  expect(trace.messages.map((row) => row.message.role)).toEqual(['user', 'assistant'])
  expect(JSON.stringify(trace.messages[1]?.message.parts)).toContain('"toolCallId"')
  expect(trace.events.map((event) => event.name)).toContain('chat.completed')
  expect(trace.events.every((event) => event.sessionId === trace.conversation.id)).toBe(true)
})
