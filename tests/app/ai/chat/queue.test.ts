import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import {
  allByTestId,
  composerView,
  mountChat,
  pressComposerKey,
  submitComposer,
  unmountChat,
  waitFor,
  writeComposer,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

let chat: MountedChat | undefined
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
  for (const key of ['platform', 'userAgent']) Reflect.deleteProperty(navigator, key)
})

/** Shortcuts read the platform from `navigator.platform` before the user agent, as on a real machine. */
function playPlatform(navigatorPlatform: string, userAgent: string): void {
  Object.defineProperty(navigator, 'platform', { configurable: true, get: () => navigatorPlatform })
  Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => userAgent })
}

const queued = (panel: MountedChat) => allByTestId(panel.root, 'chat-queued-message')
const users = (panel: MountedChat) => allByTestId(panel.root, 'chat-message-user')

/** Starts a reply that has streamed its first lines and now waits for `continuePaused`. */
async function startPausedReply(panel: MountedChat): Promise<void> {
  await submitComposer(panel, 'paused short stream')
  await waitFor(panel, () =>
    allByTestId(panel.root, 'chat-message-assistant').at(-1)?.textContent?.includes('Line 1')
  )
}

/** Whether a message written while the agent works waits and then goes next, as `shortcut` asks. */
async function queuesWhileWorking(
  navigatorPlatform: string,
  userAgent: string,
  shortcut: string
): Promise<void> {
  playPlatform(navigatorPlatform, userAgent)
  const panel = await mountChat()
  chat = panel
  await startPausedReply(panel)
  // The mock has streamed its first lines and now waits for `continuePaused`.
  const placeholder = await waitFor(panel, () => panel.root.querySelector('.cm-placeholder'))
  expect(placeholder.textContent).toContain(shortcut)

  await writeComposer(panel, 'Make it blue')
  await pressComposerKey(panel, 'Enter')
  expect(queued(panel)).toHaveLength(1)
  expect(queued(panel)[0]?.getAttribute('data-kind')).toBe('steer')
  expect(queued(panel)[0]?.textContent).toContain('Make it blue')

  await writeComposer(panel, 'Then add a caption')
  await pressComposerKey(panel, 'Enter', { altKey: true })
  expect(queued(panel)).toHaveLength(2)
  expect(queued(panel)[1]?.getAttribute('data-kind')).toBe('follow-up')

  panel.transport.continuePaused()
  await waitFor(panel, () => users(panel).length === 3 && queued(panel).length === 0)
  expect(users(panel)[1]?.textContent).toContain('Make it blue')
  expect(users(panel)[2]?.textContent).toContain('Then add a caption')
}

for (const { platform, navigatorPlatform, userAgent, shortcut } of [
  {
    platform: 'macOS',
    navigatorPlatform: 'MacIntel',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    shortcut: '⌥↵'
  },
  {
    platform: 'Windows',
    navigatorPlatform: 'Win32',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    shortcut: 'Alt+Enter'
  },
  {
    platform: 'Linux',
    navigatorPlatform: 'Linux x86_64',
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
    shortcut: 'Alt+Enter'
  }
]) {
  test(`${platform}: a message written while the agent works waits, then goes next`, () =>
    queuesWhileWorking(navigatorPlatform, userAgent, shortcut))
}

test('Up takes waiting messages back to edit', async () => {
  chat = await mountChat()
  await startPausedReply(chat)
  await writeComposer(chat, 'Make it blue')
  await pressComposerKey(chat, 'Enter')
  expect(queued(chat)).toHaveLength(1)

  await pressComposerKey(chat, 'ArrowUp')
  expect(queued(chat)).toHaveLength(0)
  expect(composerView(chat.root).state.doc.toString()).toContain('Make it blue')
  chat.transport.continuePaused()
})

test('Escape stops the reply and sends what waits at once', async () => {
  chat = await mountChat()
  await startPausedReply(chat)
  await writeComposer(chat, 'Actually, make it red')
  await pressComposerKey(chat, 'Enter')
  expect(queued(chat)).toHaveLength(1)

  await pressComposerKey(chat, 'Escape')
  await waitFor(chat, () => users(chat as MountedChat).length === 2)
  expect(users(chat)[1]?.textContent).toContain('Actually, make it red')
  expect(queued(chat)).toHaveLength(0)
})
