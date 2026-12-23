import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import type { ChatTransport, UIMessage } from 'ai'

import { overrideDocumentChatTransports } from '@/app/ai/chat/document'

import {
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { settleFully } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import { clearToasts } from '#tests/helpers/toasts'

let chat: MountedChat
beforeAll(installDom)
afterAll(uninstallDom)
beforeEach(async () => {
  chat = await mountChat()
})
afterEach(() => {
  unmountChat(chat)
  clearToasts()
})

test('creating a new chat does not connect before an explicit submission', async () => {
  let connections = 0
  overrideDocumentChatTransports((): ChatTransport<UIMessage> => {
    connections++
    return {
      async sendMessages() {
        throw new Error('Intentional test provider failure')
      },
      async reconnectToStream() {
        return null
      }
    }
  })

  button(chat.root, 'New chat').click()
  await settleFully(chat)
  await waitFor(chat, () => !button(chat.root, 'New chat').disabled)
  expect(chat.root.querySelector('.cm-content')).not.toBeNull()
  expect(connections).toBe(0)
  await submitComposer(chat, 'Connect only for this request')
  await waitFor(chat, () => connections === 1)
  expect(connections).toBe(1)
})
