import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test'

import { designModelProfile } from '@/app/ai/models'
import { modelSettingsSnapshot, replaceAIModelSettings } from '@/app/ai/models/store'
import { watchCloudAISetup } from '@/app/ai/providers/openpencil/setup'
import { addCloudServer, cloudServers, removeCloudServer } from '@/app/cloud/servers/store'
import { refreshCloudConnection } from '@/app/cloud/sessions/connection'
import { toast } from '@/app/shell/ui'

import { freshInstallModelSettings } from '#tests/helpers/ai/settings'
import { CLOUD_AI_MODEL, CLOUD_AI_REPLY, cloudAIServer } from '#tests/helpers/cloud/ai'
import {
  allByTestId,
  byTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat-panel'
import { openPopup } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { clearToasts } from '#tests/helpers/toasts'

/** How long a wait may take: the relay signs tokens and meters usage for real. */
const SLOW = 15_000
/** A test makes several such waits, so the default 5 s would end it before its own limits do. */
const TEST_TIMEOUT = SLOW * 2
/** A balance of exactly zero, however the label words it. */
const NO_CREDITS = /^\D*\b0\b\D*$/

beforeAll(installDom)
afterAll(uninstallDom)

let chat: MountedChat
let server: Awaited<ReturnType<typeof cloudAIServer>>
let stopSetup: () => void
let original: ReturnType<typeof modelSettingsSnapshot>

/**
 * Opens chat signed in to the Cloud server, which sets its AI up as the Design model, paid for by
 * the workspace whose plan includes it.
 */
let servers = 0
async function openCloudChat(options: Omit<Parameters<typeof cloudAIServer>[0], 'origin'>) {
  // The app keeps what it learned about an address, so every test has its own.
  const origin = `https://cloud-credits-${++servers}.example.com`
  server = await cloudAIServer({ ...options, origin })
  spyOn(globalThis, 'fetch').mockImplementation(server.fetch)
  const connection = await refreshCloudConnection(
    await addCloudServer({ kind: 'self-hosted', url: origin })
  )
  expect(connection.state).toBe('signed-in')
  stopSetup = watchCloudAISetup()
  chat = await mountChat({ configured: false, ready: false, mock: false })
  await waitFor(chat, () => designModelProfile.value?.name === CLOUD_AI_MODEL, SLOW)
  await waitFor(chat, () => chat.root.querySelector('.cm-content:not([aria-disabled])'), SLOW)
  await waitFor(chat, () => chat.root.textContent?.includes(CLOUD_AI_MODEL), SLOW)
}

beforeEach(() => {
  original = modelSettingsSnapshot()
  replaceAIModelSettings(freshInstallModelSettings())
})
afterEach(async () => {
  unmountChat(chat)
  stopSetup()
  for (const entry of cloudServers.value) removeCloudServer(entry.id)
  replaceAIModelSettings(original)
  clearToasts()
  await server.close()
})

function headerCredits(): HTMLElement | undefined {
  return byTestId(chat.root, 'chat-cloud-credits')
}

/** Once a reply fills some context, the context meter shows it and keeps the credits inside. */
async function creditsAfterReply(): Promise<HTMLElement> {
  const meter = await waitFor(chat, () => byTestId(chat.root, 'chat-context-meter'))
  await openPopup(chat, meter)
  return waitFor(chat, () =>
    document.body.querySelector<HTMLElement>(
      '[data-test-id="chat-context-popover"] [data-test-id="chat-cloud-credits"]'
    )
  )
}

/** Waits for the latest reply to say `text`: the relay signs tokens and meters usage for real. */
async function replied(text: string): Promise<void> {
  await waitFor(
    chat,
    () => allByTestId(chat.root, 'chat-message-assistant').at(-1)?.textContent?.includes(text),
    SLOW
  )
}

function toasts() {
  return toast.toasts.value
}

/** Runs a Cloud allowance to zero with one reply, and shows the balance it leaves. */
async function useUpAllowance(): Promise<HTMLElement> {
  await submitComposer(chat, 'Say hello')
  await replied(CLOUD_AI_REPLY)
  const credits = await creditsAfterReply()
  await waitFor(chat, () => NO_CREDITS.test(credits.textContent?.trim() ?? ''), SLOW)
  // The popover closes as Escape does.
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await chat.settle()
  return credits
}

test(
  'a Cloud model answers through the AI service and its credits go down',
  async () => {
    await openCloudChat({ allowance: 1000 })
    await waitFor(chat, () => headerCredits()?.textContent?.includes('1,000'), SLOW)

    await submitComposer(chat, 'Say hello')

    await replied(CLOUD_AI_REPLY)
    const credits = await creditsAfterReply()
    await waitFor(chat, () => credits.textContent?.includes('700'), SLOW)
    expect(server.unexpected).toEqual([])
  },
  TEST_TIMEOUT
)

test(
  'a self-hosted allowance that runs out offers nothing to buy',
  async () => {
    await openCloudChat({ allowance: 300 })
    const credits = await useUpAllowance()
    expect(credits.tagName).not.toBe('BUTTON')

    await submitComposer(chat, 'Say hello again')

    await waitFor(chat, () => toasts().length > 0, SLOW)
    expect(toasts().filter((entry) => entry.action?.label === 'Manage plan')).toHaveLength(0)
  },
  TEST_TIMEOUT
)

test(
  'a Cloud that bills offers its plan once the credits run out',
  async () => {
    await openCloudChat({ allowance: 300, bills: true })
    const credits = await useUpAllowance()
    expect(credits.tagName).toBe('BUTTON')

    await submitComposer(chat, 'Say hello again')

    await waitFor(chat, () => toasts().some((entry) => entry.action?.label === 'Manage plan'), SLOW)
  },
  TEST_TIMEOUT
)
