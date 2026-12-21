import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import {
  allByTestId,
  byTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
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

function toolCalls(): HTMLElement[] {
  return [...chat.root.querySelectorAll<HTMLElement>('[data-slot="chat-tool-call"]')]
}

async function askForOutsideTool(): Promise<HTMLElement> {
  await submitComposer(chat, 'Use the outside tool')
  return waitFor(chat, () =>
    chat.root.querySelector<HTMLElement>('[data-slot="chat-tool-call"][data-tool-state="approval"]')
  )
}

async function answer(testId: 'chat-tool-allow' | 'chat-tool-deny'): Promise<void> {
  expectDefined(byTestId(chat.root, testId), testId).click()
  await chat.settle()
}

function lastReply(): string {
  return allByTestId(chat.root, 'chat-message-assistant').at(-1)?.textContent ?? ''
}

test('a call to an outside tool waits for Allow, then the reply goes on', async () => {
  const call = await askForOutsideTool()
  expect(call.textContent).toContain('Create Issue')
  // What the call would send is open while the person decides.
  expect(call.textContent).toContain('Pricing page overflows on mobile')

  await answer('chat-tool-allow')
  await waitFor(chat, () => lastReply().includes('Filed DES-12.'))
  const [done] = toolCalls()
  expect(toolCalls()).toHaveLength(1)
  expect(done?.getAttribute('data-tool-state')).toBe('done')
  expect(byTestId(chat.root, 'chat-tool-allow')).toBeUndefined()
})

test('a denied call does not run, and the reply says so', async () => {
  await askForOutsideTool()
  await answer('chat-tool-deny')
  await waitFor(chat, () => lastReply().includes('I did not file it.'))
  expect(toolCalls()).toHaveLength(1)
  expect(toolCalls()[0]?.getAttribute('data-tool-state')).toBe('denied')
})
