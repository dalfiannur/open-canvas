import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { noop } from '@vueuse/core'

import { updateNotificationPreferences } from '@/app/settings/preferences/store'
import { requestBrowserNotificationPermission } from '@/app/shell/notifications/permission'
import { activeTab, closeTab, createTab, switchTab } from '@/app/tabs'
import ChatPanel from '@/components/chat/ChatPanel.vue'

import {
  allByTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { settleFully } from '#tests/helpers/components/interact'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import { clearToasts } from '#tests/helpers/toasts'

/** The notifications the page showed, as a recorded stand-in for the system's. */
const shown: { title: string; body: string; tag: string }[] = []

class RecordedNotification {
  static readonly permission = 'granted'
  static async requestPermission() {
    return 'granted'
  }
  constructor(title: string, options: NotificationOptions = {}) {
    shown.push({ title, body: options.body ?? '', tag: options.tag ?? '' })
  }
  addEventListener = noop
  close = noop
}

let savedNotification: PropertyDescriptor | undefined
beforeAll(async () => {
  await installDom()
  savedNotification = Object.getOwnPropertyDescriptor(globalThis, 'Notification')
  Object.defineProperty(globalThis, 'Notification', {
    configurable: true,
    writable: true,
    value: RecordedNotification
  })
  await requestBrowserNotificationPermission()
})
afterAll(async () => {
  if (savedNotification) Object.defineProperty(globalThis, 'Notification', savedNotification)
  else Reflect.deleteProperty(globalThis, 'Notification')
  await uninstallDom()
})

let chat: MountedChat | undefined
let tabIds: string[] = []
beforeEach(() => {
  shown.length = 0
  updateNotificationPreferences({ agentFinished: true, agentFailed: false })
})
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
  for (const id of tabIds) closeTab(id, 'discard')
  tabIds = []
  clearToasts()
})

test('a reply goes on while another tab is in front, and the message waiting for it goes next', async () => {
  const chatTab = createTab()
  tabIds.push(chatTab.id)
  const panel = await mountChat({ store: chatTab.store })
  chat = panel
  const replies = (view: MountedChat) => allByTestId(view.root, 'chat-message-assistant')
  const queued = (view: MountedChat) => allByTestId(view.root, 'chat-queued-message')

  await submitComposer(panel, 'Paused short stream')
  await waitFor(panel, () => replies(panel).at(-1)?.textContent?.includes('Line 1'))
  // Written while the agent works, so it waits for the reply to end.
  await submitComposer(panel, 'Then make it blue')
  expect(queued(panel)).toHaveLength(1)

  // Another document comes to the front, and the first one's panel goes with its tab.
  panel.unmount()
  const other = createTab()
  tabIds.push(other.id)
  expect(activeTab.value?.id).toBe(other.id)

  // The first document's reply finishes in the back, and the message that waited for it goes
  // next; each reply's notification says so while the other document is in front.
  panel.transport.continuePaused()
  await waitFor(panel, () => shown.length === 2)
  expect(activeTab.value?.id).toBe(other.id)

  switchTab(chatTab.id)
  const back = await mountInStore(ChatPanel, {}, chatTab.store)
  try {
    await settleFully(back)
    const reply = await waitFor(back, () => {
      const first = allByTestId(back.root, 'chat-message-assistant')[0]
      return first?.textContent?.includes('Line 41') ? first : null
    })
    expect(reply.textContent).toContain('Line 41')
    expect(allByTestId(back.root, 'chat-interrupted')).toHaveLength(0)
    const users = allByTestId(back.root, 'chat-message-user')
    expect(users).toHaveLength(2)
    expect(users.at(-1)?.textContent).toContain('Then make it blue')
    expect(allByTestId(back.root, 'chat-queued-message')).toHaveLength(0)
  } finally {
    back.unmount()
  }
})
