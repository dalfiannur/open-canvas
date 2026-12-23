import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import { DEFAULT_APP_PREFERENCES, appPreferences } from '@/app/settings/preferences/store'
import { closeTab, createTab } from '@/app/tabs'

import {
  allByTestId,
  byTestId,
  composerView,
  mountChat,
  pressComposerKey,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { settleFully } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  click,
  controlNamed,
  installStorage,
  openSettings,
  resetSettingsState,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'

beforeAll(async () => {
  await installDom()
  installStorage()
})
afterAll(async () => {
  uninstallStorage()
  await uninstallDom()
})

let chat: MountedChat | undefined
let settings: MountedComponent | undefined
let tabId: string | undefined
afterEach(() => {
  settings?.unmount()
  settings = undefined
  if (tabId) closeTab(tabId, 'discard')
  tabId = undefined
  if (chat) unmountChat(chat)
  chat = undefined
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  resetSettingsState()
})

/** The AI panel of a document in front, with a model configured and no conversation yet. */
async function emptyChat() {
  const store = createEditorStore()
  const panel = await mountChat({ store })
  chat = panel
  tabId = createTab(store).id
  await panel.settle()
  return { store, panel }
}

const suggestions = (panel: MountedChat) => byTestId(panel.root, 'chat-prompt-suggestions')

test('an example request fills the message field without sending it', async () => {
  const { panel } = await emptyChat()
  const shown = expectDefined(suggestions(panel), 'suggestions')
  button(shown, 'Screens').click()
  await panel.settle()
  expectDefined(
    [...shown.querySelectorAll<HTMLElement>('[data-test-id^="chat-prompt-suggestion-"]')].find(
      (row) => row.textContent?.includes('Dashboard')
    ),
    'Dashboard request'
  ).click()
  await panel.settle()

  const view = composerView(panel.root)
  expect(view.state.doc.toString()).toStartWith('Design an analytics dashboard')
  expect(view.hasFocus).toBe(true)
  expect(allByTestId(panel.root, 'chat-message-user')).toHaveLength(0)

  // Once a message goes, the conversation takes the examples' place.
  await pressComposerKey(panel, 'Enter')
  await waitFor(panel, () => allByTestId(panel.root, 'chat-message-user').length === 1)
  expect(allByTestId(panel.root, 'chat-message-user')[0]?.textContent?.trim()).toStartWith(
    'Design an analytics dashboard'
  )
  expect(suggestions(panel)).toBeUndefined()
})

test('a page with layers is offered what to do with them', async () => {
  const { store, panel } = await emptyChat()
  const shown = () => expectDefined(suggestions(panel), 'suggestions')
  const hasButton = (name: string) =>
    [...shown().querySelectorAll('button')].some(
      (entry) => (entry.getAttribute('aria-label') ?? entry.textContent?.trim()) === name
    )
  expect(hasButton('Review')).toBe(false)

  store.graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Hero',
    width: 200,
    height: 120
  })
  store.requestRender()
  await waitFor(panel, () => hasButton('Review'))

  button(shown(), 'Review').click()
  await panel.settle()
  expect(shown().textContent).toContain('Find and fix inconsistencies')
  button(shown(), 'All examples').click()
  await panel.settle()
  expect(hasButton('Screens')).toBe(true)
})

test('example requests can be turned off in Settings', async () => {
  const { panel, store } = await emptyChat()
  expect(suggestions(panel)).toBeDefined()

  settings = await openSettings('ai', store)
  await click(settings, controlNamed('switch', 'Example requests'))
  await settleFully(panel)

  expect(byTestId(panel.root, 'chat-empty-state')).toBeDefined()
  expect(suggestions(panel)).toBeUndefined()
})
