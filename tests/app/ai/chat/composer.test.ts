import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import {
  allByTestId,
  byTestId,
  composerView,
  mountChat,
  pressComposerKey,
  submitComposer,
  unmountChat,
  waitFor,
  writeComposer,
  type MountedChat
} from '#tests/helpers/components/chat-panel'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

let chat: MountedChat
beforeAll(installDom)
afterAll(uninstallDom)
beforeEach(async () => {
  chat = await mountChat()
})
afterEach(() => unmountChat(chat))

function sendButton(): HTMLButtonElement {
  const found = byTestId(chat.root, 'chat-send-button')
  if (!(found instanceof HTMLButtonElement)) throw new Error('No send button')
  return found
}

test('composer enables submission only for non-empty input', async () => {
  expect(sendButton().disabled).toBe(true)
  await writeComposer(chat, 'Make a red rectangle')
  expect(sendButton().disabled).toBe(false)
})

test('Shift+Enter inserts a line break without submitting', async () => {
  await writeComposer(chat, 'First line')
  await pressComposerKey(chat, 'Enter', { shiftKey: true })
  const view = composerView(chat.root)
  view.dispatch(view.state.replaceSelection('Second line'))
  await chat.settle()

  const lines = [...chat.root.querySelectorAll('.cm-line')].map((line) => line.textContent)
  expect(lines).toEqual(['First line', 'Second line'])
  expect(allByTestId(chat.root, 'chat-message-user')).toHaveLength(0)
})

test('Enter submits and clears input', async () => {
  await submitComposer(chat, 'Hello there')
  const message = await waitFor(chat, () => byTestId(chat.root, 'chat-message-user'))

  expect(message.textContent?.trim()).toBe('Hello there')
  expect(composerView(chat.root).state.doc.toString()).toBe('')
  expect(sendButton().disabled).toBe(true)
})
