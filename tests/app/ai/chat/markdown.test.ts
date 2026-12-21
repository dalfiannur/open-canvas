import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import {
  allByTestId,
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

/** Sends `text` and returns the assistant's reply once it has settled into static Markdown. */
async function reply(text: string): Promise<HTMLElement> {
  await submitComposer(chat, text)
  return waitFor(chat, () => {
    const message = allByTestId(chat.root, 'chat-message-assistant').at(-1)
    const markdown = message?.querySelector('[data-slot="chat-markdown"] .markdown-content')
    return markdown?.getAttribute('data-markdown-mode') === 'static' ? message : null
  })
}

test('completed responses release streaming parser history', async () => {
  await reply('Show a code block')

  const markdown = [
    ...chat.root.querySelectorAll('[data-slot="chat-markdown"] .markdown-content')
  ].at(-1)
  expect(markdown?.getAttribute('data-markdown-mode')).toBe('static')
  await waitFor(chat, () => markdown?.querySelector('.shiki'))
})

test('Markdown blocks unsafe links and cross-origin images', async () => {
  const approvedImageURL = new URL('/assets/approved.png', document.location.href).href
  const assistant = await reply('Show unsafe Markdown')

  expect(assistant.querySelectorAll('a[href^="javascript:"]')).toHaveLength(0)
  expect(assistant.querySelectorAll('img[src^="data:"]')).toHaveLength(0)
  expect(assistant.querySelector('img[alt="approved"]')?.getAttribute('src')).toBe(approvedImageURL)
  expect(assistant.querySelectorAll('img[alt="unapproved"]')).toHaveLength(0)
  expect(assistant.querySelectorAll('img[alt="insecure"]')).toHaveLength(0)
  const safe = [...assistant.querySelectorAll('a')].find((link) => link.textContent === 'safe')
  expect(safe?.getAttribute('href')).toBe('https://openpencil.dev')
})

test('tables read as part of the reply, with copy as their only action', async () => {
  const assistant = await reply('Show a markdown table')

  const cell = [...assistant.querySelectorAll('td')].find((item) => item.textContent === 'Hover')
  expect(cell).toBeDefined()
  expect(assistant.querySelectorAll('[data-markdown="table-controls"] button')).toHaveLength(1)
  // Links show no favicon: that would request `/favicon.ico` from every linked site.
  const guide = [...assistant.querySelectorAll('a')].find(
    (link) => link.textContent === 'the guide'
  )
  expect(guide).toBeDefined()
  expect(assistant.querySelectorAll('a img')).toHaveLength(0)
})
