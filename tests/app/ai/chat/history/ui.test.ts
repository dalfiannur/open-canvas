import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { setAPIKey } from '@/app/ai/chat/storage'

import {
  allByTestId,
  byTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat-panel'
import { openPopup, settleFully, typeIntoInput } from '#tests/helpers/components/interact'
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

function lastUser(): string {
  return allByTestId(chat.root, 'chat-message-user').at(-1)?.textContent ?? ''
}

/** Sends `text` and waits for the reply to finish. */
async function converse(text: string): Promise<void> {
  const before = allByTestId(chat.root, 'chat-message-assistant').length
  await submitComposer(chat, text)
  await waitFor(chat, () => allByTestId(chat.root, 'chat-message-assistant').length > before)
  await waitFor(chat, () => !button(chat.root, 'New chat').disabled)
}

async function newChat(): Promise<void> {
  button(chat.root, 'New chat').click()
  await settleFully(chat)
  await waitFor(chat, () => !button(chat.root, 'New chat').disabled)
}

async function openHistory(): Promise<void> {
  await openPopup(chat, button(chat.root, 'Conversation history'))
}

function titles(): string[] {
  return [...document.body.querySelectorAll('[aria-label="Conversation history"] button')]
    .map((row) => row.textContent?.trim() ?? '')
    .filter((text) => text && text !== 'This document' && text !== 'All documents')
}

test('multiple conversations preserve messages and manual titles', async () => {
  await converse('Create the first dashboard')
  await newChat()
  expect(allByTestId(chat.root, 'chat-message-user')).toHaveLength(0)
  expect(
    [...chat.root.querySelectorAll('button')].some(
      (candidate) => candidate.getAttribute('aria-label') === 'Conversation actions'
    )
  ).toBe(false)
  expect(chat.root.querySelector('[role=checkbox][aria-label="All chats"]')).toBeNull()
  await converse('Create the second dashboard')

  await openHistory()
  const search = document.body.querySelector<HTMLInputElement>(
    'input[aria-label="Search conversations…"]'
  )
  if (!search) throw new Error('No search field')
  typeIntoInput(search, 'first dashboard')
  await settleFully(chat)
  expect(titles()).toEqual(['Create the first dashboard'])
  button(document.body, 'Create the first dashboard').click()
  await waitFor(chat, () => lastUser().includes('Create the first dashboard'))

  await openPopup(chat, button(chat.root, 'Conversation actions'))
  popupEntry('menuitem', 'Rename').click()
  await settleFully(chat)
  const title = chat.root.querySelector<HTMLInputElement>('input[aria-label="Conversation title"]')
  if (!title) throw new Error('No title field')
  typeIntoInput(title, 'First design')
  await chat.settle()
  button(chat.root, 'Save').click()
  await waitFor(chat, () => byTestId(chat.root, 'chat-title')?.textContent === 'First design')
})

test('saved transcripts remain readable after reload without provider setup', async () => {
  await converse('A durable conversation')
  await newChat()
  // A reload keeps the saved chats but not the key held in memory, and opens another document.
  unmountChat(chat)
  await setAPIKey('')
  chat = await mountChat({ configured: false })

  await openHistory()
  // Only this document's chats are listed until the scope widens.
  expect(titles().some((title) => title.includes('A durable conversation'))).toBe(false)
  const all = [...document.body.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === 'All documents'
  )
  all?.click()
  await settleFully(chat)
  const saved = [...document.body.querySelectorAll('button')].find((candidate) =>
    candidate.textContent?.includes('A durable conversation')
  )
  if (!saved) throw new Error('The saved conversation is not listed')
  saved.click()
  await waitFor(chat, () => lastUser().includes('A durable conversation'))
  expect(allByTestId(chat.root, 'chat-message-assistant').length).toBeGreaterThan(0)
})
