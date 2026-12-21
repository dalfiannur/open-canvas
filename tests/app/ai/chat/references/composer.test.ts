import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { strToU8, zipSync } from 'fflate'

import { uploadSkill } from '@/app/ai/skills/library'
import { setActiveEditorStore } from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session/create'

import {
  allByTestId,
  byTestId,
  composerView,
  mountChat,
  pressComposerKey,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat-panel'
import { settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { optionMatching } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

const SKILL =
  '---\nname: grid\ndescription: Lay out pages on an eight-point grid.\n---\n# Grid\n\nSnap every frame to multiples of 8.'

let chat: MountedChat | undefined
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
})

/** The chat of a document with a frame named Hero, which the references name. */
async function chatWithHero(): Promise<{ chat: MountedChat; heroId: string }> {
  const store = createEditorStore()
  setActiveEditorStore(store)
  const hero = store.graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Hero',
    width: 200,
    height: 120
  })
  store.select([])
  chat = await mountChat({ store })
  return { chat, heroId: hero.id }
}

/** Types into the message field as a keyboard does: `input.type` is what completions open on. */
async function type(panel: MountedChat, text: string): Promise<void> {
  const view = composerView(panel.root)
  view.dispatch({ ...view.state.replaceSelection(text), userEvent: 'input.type' })
  await settleFully(panel)
  // A completion opens a moment after typing.
  await wait(150)
  await panel.settle()
}

/** What the message field shows: chips read as their labels, as `toHaveText` reads it. */
const composerText = (panel: MountedChat): string | null | undefined =>
  byTestId(panel.root, 'chat-input')?.textContent

const completionOptions = () => [...document.querySelectorAll<HTMLElement>('[role=option]')]

/** Picks a completion as a click on its row does. */
async function pick(panel: MountedChat, name: RegExp): Promise<void> {
  await waitFor(panel, () =>
    completionOptions().some((option) => name.test(option.textContent ?? ''))
  )
  optionMatching(document.body, name).dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
  )
  await settleFully(panel)
}

const chipsIn = (root: ParentNode) => [
  ...root.querySelectorAll<HTMLElement>('[data-slot="chat-reference"]')
]

test('@ inserts a layer as a chip that the reply shows and that selects the layer', async () => {
  const { chat: panel, heroId } = await chatWithHero()
  const input = byTestId(panel.root, 'chat-input') as HTMLElement

  // An `@` inside a word, as in an address, is not a reference.
  await type(panel, 'ann@Her')
  expect(
    completionOptions().filter((option) => /Hero/.test(option.textContent ?? ''))
  ).toHaveLength(0)
  const view = composerView(panel.root)
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' } })
  await type(panel, 'Tighten @Her')
  await pick(panel, /Hero/)
  const draftChip = chipsIn(input)
  expect(draftChip).toHaveLength(1)
  expect(draftChip[0]?.textContent?.trim()).toBe('Hero')
  await type(panel, 'please')
  await pressComposerKey(panel, 'Enter')

  await waitFor(panel, () => allByTestId(panel.root, 'chat-message-user').length === 1)
  const sent = chipsIn(allByTestId(panel.root, 'chat-message-user')[0] as HTMLElement)
  expect(sent.map((chip) => chip.textContent?.trim())).toEqual(['Hero'])
  expect(panel.transport.lastRequest()).toContain(
    `(openpencil://node/${encodeURIComponent(heroId)})`
  )

  // The mock reply repeats the request, so it carries the reference too.
  const replied = await waitFor(panel, () =>
    allByTestId(panel.root, 'chat-message-assistant')
      .at(-1)
      ?.querySelector<HTMLElement>('button[data-slot="chat-reference"]')
  )
  expect(replied.textContent).toContain('Hero')
  replied.click()
  await waitFor(panel, () => [...panel.store.state.selectedIds].join(',') === heroId)
  expect([...panel.store.state.selectedIds]).toEqual([heroId])
})

test('/ starts a message with a skill', async () => {
  chat = await mountChat()
  // Settings' Upload skill reads the chosen archive with this.
  const archive = zipSync({ 'grid/SKILL.md': strToU8(SKILL) })
  const uploaded = await uploadSkill(new File([archive], 'grid.zip', { type: 'application/zip' }))
  expect(uploaded.ok).toBe(true)

  await type(chat, '/')
  await pick(chat, /skill:grid/)
  await type(chat, 'lay out the hero')
  expect(composerText(chat)).toBe('/skill:grid lay out the hero')
  // The command is a chip, as a reference is, so the chat reads it from the link.
  expect(chat.root.querySelector('[data-reference-kind="command"]')?.textContent?.trim()).toBe(
    '/skill:grid'
  )
})

test('a command typed in full becomes a chip once a space follows it', async () => {
  chat = await mountChat()
  await type(chat, '/compact')
  await waitFor(chat, () =>
    completionOptions().some((option) => /\/compact/.test(option.textContent ?? ''))
  )
  // A completion ignores keys for a moment after it opens, so a stray key cannot accept it.
  await wait(150)
  await pressComposerKey(chat, ' ')
  await type(chat, 'keep the colors')
  expect(chat.root.querySelector('[data-reference-kind="command"]')?.textContent?.trim()).toBe(
    '/compact'
  )
  expect(composerText(chat)).toBe('/compact keep the colors')
})

test('editing a sent message keeps its chips and Escape cancels', async () => {
  const { chat: panel } = await chatWithHero()
  await type(panel, 'Widen @Her')
  await pick(panel, /Hero/)
  await pressComposerKey(panel, 'Enter')
  await waitFor(panel, () => allByTestId(panel.root, 'chat-message-assistant').length === 1)

  const message = allByTestId(panel.root, 'chat-message-user')[0] as HTMLElement
  const edit = await waitFor(panel, () =>
    [...message.querySelectorAll<HTMLElement>('button')].find(
      (candidate) => candidate.getAttribute('aria-label') === 'Edit message'
    )
  )
  edit.click()
  const editor = await waitFor(panel, () =>
    panel.root.querySelector<HTMLElement>('[data-slot="chat-message-editor"] .cm-content')
  )
  expect(editor.getAttribute('aria-label')).toBe('Edit message')
  expect(chipsIn(editor).map((chip) => chip.textContent?.trim())).toEqual(['Hero'])
  expect(document.activeElement).toBe(editor)
  const event = { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }
  editor.dispatchEvent(new KeyboardEvent('keydown', event))
  await waitFor(panel, () => panel.root.querySelector('[data-slot="chat-message-editor"]') === null)
})
