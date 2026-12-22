import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { propertiesTab } from '@/app/ai/chat/panel'
import { updateNotificationPreferences } from '@/app/settings/preferences/store'
import { requestBrowserNotificationPermission } from '@/app/shell/notifications/permission'
import { toast } from '@/app/shell/ui'
import { activeTab, closeTab, createTab, switchTab } from '@/app/tabs'

import {
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  allByTestId,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { clearToasts } from '#tests/helpers/toasts'

interface Shown {
  title: string
  body: string
  tag: string
}

/** The notifications the page showed, and a way to click the latest one, as the system does. */
const shown: Shown[] = []
const clickers: Array<() => void> = []

class RecordedNotification {
  static readonly permission = 'granted'
  static async requestPermission() {
    return 'granted'
  }
  private readonly listeners = new Map<string, () => void>()
  constructor(title: string, options: NotificationOptions = {}) {
    shown.push({ title, body: options.body ?? '', tag: options.tag ?? '' })
    clickers[shown.length - 1] = () => this.listeners.get('click')?.()
  }
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener)
  }
  close() {
    this.listeners.get('close')?.()
  }
}

/** The properties panel's tab, read afresh (a read after a write is narrowed to what was written). */
const shownTab = (): string => propertiesTab.value

function clickLatestNotification(): void {
  clickers.at(-1)?.()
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
  // The page reads the permission once; asking for it again, as a click in Settings does, reads it now.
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
  clickers.length = 0
  updateNotificationPreferences({ agentFinished: false, agentFailed: false })
  propertiesTab.value = 'design'
})
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
  for (const id of tabIds) closeTab(id, 'discard')
  tabIds = []
  clearToasts()
})

/** The AI panel of a document in a tab of its own, as a person has it open. */
async function chatInNewTab(): Promise<{ chat: MountedChat; tabId: string }> {
  const tab = createTab()
  tabIds.push(tab.id)
  chat = await mountChat({ store: tab.store })
  return { chat, tabId: tab.id }
}

async function reply(panel: MountedChat, text: string, count: number): Promise<void> {
  await submitComposer(panel, text)
  await waitFor(panel, () => allByTestId(panel.root, 'chat-message-assistant').length === count)
}

test('a finished reply notifies only when turned on, and its click shows that chat', async () => {
  const { chat: panel, tabId } = await chatInNewTab()
  await reply(panel, 'First request', 1)
  expect(allByTestId(panel.root, 'chat-message-assistant')[0]?.textContent).toContain(
    'mock response'
  )
  expect(shown).toEqual([])

  updateNotificationPreferences({ agentFinished: true })
  // Text before a reply's tool calls only announces them; the answer is its last text.
  await reply(panel, 'Answer in multiple parts', 2)
  await waitFor(panel, () => shown.length === 1)
  expect(shown).toEqual([
    {
      // The title names who replied and where.
      title: expect.stringMatching(/OpenRouter.*Untitled/),
      body: 'Second',
      tag: `agent:${tabId}`
    }
  ])

  // Markdown reads as its text, without tables, task boxes, code ticks, or link targets.
  await reply(panel, 'Show a markdown table', 3)
  await waitFor(panel, () => shown.length === 2)
  const preview = shown.at(-1)?.body ?? ''
  expect(preview).toMatch(
    /^The button now has these states: Variants created Checked in preview See the guide\.$/
  )
  expect(preview).not.toMatch(/[|*`[\]]/)

  // Another document and the Design tab are in view when the notification is clicked.
  const other = createTab()
  tabIds.push(other.id)
  expect(activeTab.value?.id).toBe(other.id)
  propertiesTab.value = 'design'
  clickLatestNotification()
  expect(activeTab.value?.id).toBe(tabId)
  expect(shownTab()).toBe('ai')

  // With the panels hidden, the click shows them again.
  switchTab(other.id)
  propertiesTab.value = 'design'
  panel.store.state.showUI = false
  clickLatestNotification()
  expect(activeTab.value?.id).toBe(tabId)
  expect(panel.store.state.showUI).toBe(true)
  expect(shownTab()).toBe('ai')
})

test('a failed reply notifies when turned on', async () => {
  const { chat: panel, tabId } = await chatInNewTab()
  await submitComposer(panel, 'Use the expired key')
  await waitFor(panel, () =>
    toast.toasts.value.some((entry) => entry.message.includes('invalid or expired'))
  )
  expect(shown).toEqual([])

  updateNotificationPreferences({ agentFailed: true })
  await submitComposer(panel, 'Use the expired key again')
  await waitFor(panel, () => shown.length === 1)
  expect(shown).toEqual([
    {
      title: expect.stringMatching(/OpenRouter.*Untitled/),
      // A failure is announced as one, not quoted from the reply.
      body: expect.not.stringContaining('expired key'),
      tag: `agent:${tabId}`
    }
  ])
  expect(shown.at(0)?.body.trim()).toBeTruthy()
})
