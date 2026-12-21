import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, jest, test } from 'bun:test'

import { until } from '@vueuse/core'
import { effectScope, nextTick, type EffectScope } from 'vue'

import { asDouble } from '@open-pencil/test-support/doubles'

import { useAutosaveFeedback } from '@/app/document/autosave/feedback'
import { updateNotificationPreferences } from '@/app/settings/preferences/store'
import { requestBrowserNotificationPermission } from '@/app/shell/notifications/permission'
import { toast } from '@/app/shell/ui'
import { closeTab, createTab, type Tab } from '@/app/tabs'

import { settle } from '#tests/helpers/async'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { clearToasts } from '#tests/helpers/toasts'

/** Autosave's wait after the last edit. */
const EDIT_SAVE_DELAY_MS = 3_000

/** What the file does: counts its writes and fails them, as a full disk would. */
const disk = { writes: 0, full: false }

/** The notifications the app showed. */
const shown: { title: string; body: string; tag: string }[] = []

class RecordedNotification {
  static readonly permission = 'granted'
  static async requestPermission() {
    return 'granted'
  }
  constructor(title: string, options: NotificationOptions = {}) {
    shown.push({ title, body: options.body ?? '', tag: options.tag ?? '' })
  }
  addEventListener = () => undefined
  close = () => undefined
}

function planHandle(): FileSystemFileHandle {
  let modified = 1
  return asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'Plan.fig',
    getFile: async () => new File([new Uint8Array()], 'Plan.fig', { lastModified: modified }),
    createWritable: async () => {
      disk.writes++
      if (disk.full) throw new Error('disk full')
      return new WritableStream({
        close() {
          modified++
        }
      })
    }
  })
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

let scope: EffectScope | undefined
let tab: Tab | undefined
beforeEach(() => {
  shown.length = 0
  disk.writes = 0
  disk.full = false
  updateNotificationPreferences({ saveFailed: true })
})
afterEach(async () => {
  scope?.stop()
  scope = undefined
  if (tab) await closeTab(tab.id, 'discard')
  tab = undefined
  clearToasts()
})

/** An open file document with autosave on, whose failures the app reports. */
async function openPlan(): Promise<Tab> {
  tab = createTab()
  tab.store.setDocumentSource('Plan.fig', 'fig', planHandle())
  tab.store.state.documentName = 'Plan'
  await settle()
  tab.store.setAutosave(true)
  scope = effectScope()
  scope.run(useAutosaveFeedback)
  return tab
}

/** Edits the document and lets autosave's wait pass, then the write it starts. */
async function edit({ store }: Tab): Promise<void> {
  const writesBefore = disk.writes
  jest.useFakeTimers()
  try {
    store.markDocumentChanged()
    await nextTick()
    jest.advanceTimersByTime(EDIT_SAVE_DELAY_MS)
  } finally {
    jest.useRealTimers()
  }
  // The write runs on real timers, as slowly as a busy process lets it; a failure is reported once
  // it has settled.
  for (let wait = 0; disk.writes === writesBefore && wait < 500; wait++) await Bun.sleep(10)
  await Bun.sleep(20)
}

const failures = () => toast.toasts.value.filter((entry) => entry.message.includes('disk full'))

test('a failed autosave stays shown, notifies once while away, and saves on retry', async () => {
  const opened = await openPlan()
  const { store, id } = opened
  disk.full = true
  await edit(opened)

  // The failure names the document and the write's error.
  expect(failures()).toHaveLength(1)
  expect(failures()[0]?.message).toContain('Plan')
  expect(failures()[0]?.sticky).toBe(true)
  expect(shown).toEqual([
    { title: expect.stringContaining('Plan'), body: 'disk full', tag: `save:${id}` }
  ])

  // Failing again keeps one failure on screen and sends no second notification.
  await edit(opened)
  expect(disk.writes).toBe(2)
  expect(failures()).toHaveLength(1)
  expect(shown).toHaveLength(1)

  disk.full = false
  const failure = failures()[0]
  expect(failure?.action?.label).toBe('Retry save')
  failure?.action?.run(failure.id)
  await until(() => store.hasUnsavedChanges()).toBe(false)
  await nextTick()
  expect(failures()).toHaveLength(0)
  expect(disk.writes).toBe(3)
})

test('a later successful save ends the failure, and the next failure notifies again', async () => {
  const opened = await openPlan()
  disk.full = true
  await edit(opened)
  expect(failures()).toHaveLength(1)

  disk.full = false
  await edit(opened)
  await until(() => opened.store.hasUnsavedChanges()).toBe(false)
  await nextTick()
  expect(failures()).toHaveLength(0)

  disk.full = true
  await edit(opened)
  expect(failures()).toHaveLength(1)
  expect(shown).toHaveLength(2)
})

test('a failure of a document that was closed is not reported', async () => {
  const opened = await openPlan()
  disk.full = true
  await edit(opened)
  expect(failures()).toHaveLength(1)
  await closeTab(opened.id, 'discard')
  await settle()
  expect(failures()).toHaveLength(0)
})
