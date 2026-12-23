import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import * as v from 'valibot'
import { computed, defineComponent, h, ref } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createChatQueue } from '@/app/ai/chat/queue'
import { createChatSessionManager } from '@/app/ai/chat/session'
import { createChatChoices } from '@/app/ai/chat/thinking'
import { diagnostics } from '@/app/diagnostics'
import {
  DIAGNOSTICS_RETENTION_DEFAULT,
  resolveDiagnosticsRetention,
  useDiagnosticsSettings
} from '@/app/diagnostics/settings'
import { toast } from '@/app/shell/ui'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'
import AppMenu from '@/components/shell/AppMenu.vue'

import {
  chooseOption,
  openPopup,
  pressKey,
  settleFully,
  wait
} from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { comboboxNamed, popupEntry } from '#tests/helpers/components/query'
import {
  accessibleDescription,
  activateStore,
  chosen,
  controlNamed,
  controlsNamed,
  fill,
  findButton,
  installStorage,
  openSettings,
  openSettingsSection,
  pageText,
  pressButton,
  resetSettingsState,
  settleUntil,
  settingsRow,
  spinbuttonIn,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'

beforeAll(async () => {
  await installDom()
  installStorage()
  // The window's error handlers, which record what nothing else caught.
  toast.setupGlobalErrorHandler()
})
afterAll(async () => {
  // Popups close on timers that read the page.
  await wait(50)
  uninstallStorage()
  await uninstallDom()
})

/** The JSON that Copy diagnostics puts on the clipboard, as far as these tests read it. */
const reportSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    environment: v.object({ app: v.string(), shell: v.string() }),
    events: v.array(
      v.object({
        name: v.string(),
        sessionId: v.optional(v.string()),
        runId: v.optional(v.string()),
        attributes: v.record(v.string(), v.unknown())
      })
    )
  })
)

let mounted: MountedComponent | undefined
let restores: (() => void)[] = []
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  for (const restore of restores) restore()
  restores = []
  useDiagnosticsSettings().diagnosticsRetention.value = DIAGNOSTICS_RETENTION_DEFAULT
  await diagnostics.clear()
  resetSettingsState()
})

/** Replies to every message with a short answer, as a model that finished would. */
function replyingTransport() {
  return {
    sendMessages: async () =>
      new ReadableStream({
        start(controller) {
          controller.enqueue({ type: 'start', messageId: crypto.randomUUID() })
          controller.enqueue({ type: 'text-start', id: 'text-1' })
          controller.enqueue({ type: 'text-delta', id: 'text-1', delta: 'Done.' })
          controller.enqueue({ type: 'text-end', id: 'text-1' })
          controller.enqueue({ type: 'finish', finishReason: 'stop' })
          controller.close()
        }
      }),
    reconnectToStream: async () => null
  }
}

/** Sends `texts` as requests of one conversation and waits for each reply. */
async function converse(...texts: string[]): Promise<void> {
  const session = createChatSessionManager({
    isConfigured: computed(() => true),
    isACPProvider: computed(() => false),
    isHarnessProvider: computed(() => false),
    providerID: computed(() => 'openrouter'),
    credentialsReady: Promise.resolve(),
    store: activateStore(),
    choices: createChatChoices(),
    queue: createChatQueue(),
    revisions: { transport: ref(0), harness: ref(0) }
  })
  session.setOverrideTransport(replyingTransport)
  const chat = expectDefined(await session.ensureChat(), 'chat')
  for (const text of texts) await chat.sendMessage({ text })
}

/** Takes what the app copies, which it hands to the page's copy command. */
function captureClipboard(): { read(): string } {
  let copied = ''
  const original = Object.getOwnPropertyDescriptor(document, 'execCommand')
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (command: string) => {
      if (command !== 'copy') return false
      copied = document.querySelector('textarea')?.value ?? ''
      return true
    }
  })
  restores.push(() => {
    if (original) Object.defineProperty(document, 'execCommand', original)
    else Reflect.deleteProperty(document, 'execCommand')
  })
  return { read: () => copied }
}

test('Settings exports correlated chat telemetry without conversation content', async () => {
  const clipboard = captureClipboard()
  await converse(
    'Private conversation content must not enter diagnostics',
    'A second request in the same conversation'
  )
  const panel = await openSettings('diagnostics')
  mounted = panel
  await pressButton(panel, 'Copy diagnostics')
  await settleUntil(panel, () => findButton('Copied') !== undefined)
  expect(findButton('Copied')).toBeDefined()
  const text = clipboard.read()
  const { environment, events } = v.parse(reportSchema, text)
  expect(environment).toMatchObject({ app: expect.any(String), shell: 'browser' })
  const completed = events.filter((event) => event.name === 'chat.completed')
  expect(completed).toHaveLength(2)
  expect(completed[0]?.sessionId).toEqual(expect.any(String))
  expect(completed[1]?.sessionId).toBe(completed[0]?.sessionId)
  expect(completed[0]?.runId).toEqual(expect.any(String))
  expect(completed[1]?.runId).toEqual(expect.any(String))
  expect(completed[1]?.runId).not.toBe(completed[0]?.runId)
  expect(text).not.toContain('Private conversation content')
  expect(text).not.toContain('A second request')
})

test('Settings saves the diagnostics report as a file', async () => {
  // Without a save picker the page downloads the file.
  const saved: { name: string; blob: Blob }[] = []
  const createObjectURL = URL.createObjectURL
  let lastBlob: Blob | undefined
  URL.createObjectURL = (object) => {
    lastBlob = object instanceof Blob ? object : undefined
    return 'blob:diagnostics'
  }
  const onClick = (event: Event) => {
    if (!(event.target instanceof HTMLAnchorElement) || !event.target.download) return
    event.preventDefault()
    if (lastBlob) saved.push({ name: event.target.download, blob: lastBlob })
  }
  document.addEventListener('click', onClick, true)
  restores.push(() => {
    URL.createObjectURL = createObjectURL
    document.removeEventListener('click', onClick, true)
  })
  await converse('A request to record')
  const panel = await openSettings('diagnostics')
  mounted = panel
  await pressButton(panel, 'Save diagnostics…')

  expect(saved).toHaveLength(1)
  expect(saved[0]?.name).toMatch(/\.json$/)
  const { environment, events } = v.parse(reportSchema, await saved[0]?.blob.text())
  expect(environment).toMatchObject({ shell: 'browser' })
  expect(events.map((event) => event.name)).toContain('chat.completed')
})

test('diagnostics retention offers presets and accepts a bounded custom value', async () => {
  const panel = await openSettings('diagnostics')
  mounted = panel
  const row = settingsRow('Diagnostics retention')
  expect(row.textContent).toContain('Keep up to this many recent events locally.')
  const retention = comboboxNamed(row, 'Diagnostics retention')
  expect(chosen(retention)).toBe('500')

  // A custom value is validated against the supported range before it is kept.
  await chooseOption(panel, retention, 'Custom…')
  const custom = expectDefined(spinbuttonIn(row, /Diagnostics retention/), 'custom field')
  await fill(panel, custom, '10')
  pressKey(custom, 'Enter')
  await panel.settle()
  expect(custom.getAttribute('aria-invalid')).toBe('true')
  expect(accessibleDescription(custom)).toMatch(/Enter a whole number from 50 to 20000/)

  await fill(panel, custom, '750')
  pressKey(custom, 'Enter')
  await settleFully(panel)
  expect(custom.getAttribute('aria-invalid')).toBe('false')

  // What is kept reads back as the same value, and Settings shows it as custom.
  const { diagnosticsRetention } = useDiagnosticsSettings()
  expect(resolveDiagnosticsRetention(String(diagnosticsRetention.value))).toBe(750)
  panel.unmount()
  mounted = await openSettings('diagnostics')
  const reopened = settingsRow('Diagnostics retention')
  expect(chosen(comboboxNamed(reopened, 'Diagnostics retention'))).toBe('Custom…')
  expect(spinbuttonIn(reopened, /Diagnostics retention/)?.value).toBe('750')

  // Presets remain one click and persist without revealing the field.
  await chooseOption(mounted, comboboxNamed(reopened, 'Diagnostics retention'), '1000')
  expect(chosen(comboboxNamed(reopened, 'Diagnostics retention'))).toBe('1000')
  expect(diagnosticsRetention.value).toBe(1000)
  mounted.unmount()
  mounted = await openSettings('diagnostics')
  const preset = settingsRow('Diagnostics retention')
  expect(chosen(comboboxNamed(preset, 'Diagnostics retention'))).toBe('1000')
  expect(spinbuttonIn(preset, /.*/)).toBeUndefined()
})

test('uncaught errors are listed with their stack and can be filtered and copied', async () => {
  const clipboard = captureClipboard()
  await converse('A request that records info events')
  const message = 'Attempting to define property on object that is not extensible.'
  window.dispatchEvent(new ErrorEvent('error', { error: new TypeError(message), message }))
  const panel = await openSettings('diagnostics')
  mounted = panel
  await settleUntil(panel, () => findButton(/Error: TypeError/) !== undefined)

  const events = expectDefined(
    document.querySelector<HTMLElement>('[data-slot=diagnostics-events]'),
    'event list'
  )
  const failure = () => expectDefined(findButton(/Error: TypeError/, events), 'failure row')
  expect(failure().textContent).toContain(message)
  failure().click()
  await settleFully(panel)
  expect(events.querySelector('pre')?.textContent).toContain('TypeError')
  // Events recorded before Settings opened are counted.
  expect(pageText()).toMatch(/[1-9]\d* events · /)

  // Info events such as the completed chat drop out when only problems are shown.
  expect(findButton(/AI chat completed/, events)).toBeDefined()
  expectDefined(
    [...events.querySelectorAll<HTMLElement>('button, [role=radio]')].find(
      (control) => control.textContent?.trim() === 'Errors and warnings'
    )
  ).click()
  await settleFully(panel)
  expect(findButton(/AI chat completed/, events)).toBeUndefined()
  expect(failure()).toBeDefined()

  await pressButton(panel, 'Copy diagnostics')
  await settleUntil(panel, () => clipboard.read().includes('runtime.error'))
  expect(findButton('Copied')).toBeDefined()
  const report = v.parse(reportSchema, clipboard.read())
  const runtime = report.events.find((event) => event.name === 'runtime.error')
  expect(runtime?.attributes).toMatchObject({ source: 'window', errorName: 'TypeError' })
  expect(String(runtime?.attributes.stack)).toContain('TypeError')
})

test('Help › Diagnostics opens its own page, and usage history is switched on the Usage page', async () => {
  const Host = defineComponent({ render: () => [h(AppMenu), h(SettingsDialog)] })
  const store = activateStore()
  const panel = await mountInStore(Host, {}, store)
  mounted = panel
  await openPopup(panel, testId('menubar-help'))
  const item = popupEntry('menuitem', 'Diagnostics…')
  item.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
  item.click()
  await settleFully(panel)
  await wait(20)
  await settleFully(panel)
  expect(testId('settings-section-diagnostics').getAttribute('aria-selected')).toBe('true')
  testId('settings-diagnostics-panel')
  expect(controlsNamed('switch', 'Usage history')).toHaveLength(0)

  await openSettingsSection(panel, 'usage')
  const history = controlNamed('switch', 'Usage history', testId('settings-usage-panel'))
  expect(history.getAttribute('data-state')).toBe('checked')
})
