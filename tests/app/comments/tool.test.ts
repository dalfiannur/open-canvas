import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { reactive } from 'vue'

import { readComments } from '@open-pencil/scene-graph/comments'
import { expectDefined } from '@open-pencil/test-support/assert'

import { useComments } from '@/app/comments/use'
import { appPreferences } from '@/app/settings/preferences/store'
import CommandPalette from '@/components/commands/CommandPalette.vue'

import { removeAllTabs, until } from '#tests/helpers/components/app-shell'
import { installCanvasDom, modKey } from '#tests/helpers/components/canvas-input'
import {
  commentTool,
  composerNamed,
  items,
  list,
  messages,
  moveTool,
  onScreen,
  openCommentsWorkspace,
  pins,
  placeComment,
  pressed,
  thread,
  type CommentsWorkspace
} from '#tests/helpers/components/comments'
import { pressKey, typeIntoInput } from '#tests/helpers/components/interact'
import { mountInStore, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installCanvasDom)
afterAll(uninstallDom)

let workspace: CommentsWorkspace | undefined
afterEach(() => {
  workspace?.close()
  workspace = undefined
  removeAllTabs()
  appPreferences.value.comments.showOnCanvas = true
})

/** The Comment tool picked with C over a document with a layer to comment on, and a first comment placed. */
async function withFirstComment() {
  workspace = await openCommentsWorkspace()
  const { store, keys, settle } = workspace
  const rect = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 200,
    height: 150
  })
  keys.press('c', 'KeyC')
  await settle()
  const at = onScreen(store, { x: 150, y: 150 })
  await placeComment(workspace, at.x, at.y, 'first note')
  return { workspace, rect }
}

test('C picks the Comment tool, and the comment placed with it opens its thread', async () => {
  workspace = await openCommentsWorkspace()
  const { store, keys, settle } = workspace
  store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 200,
    height: 150
  })
  expect(pressed(commentTool())).toBe('false')

  keys.press('c', 'KeyC')
  await settle()
  expect(store.state.activeTool).toBe('COMMENT')
  expect(pressed(commentTool())).toBe('true')
  expect(pressed(moveTool())).toBe('false')
  expect(list()).not.toBeNull()

  const at = onScreen(store, { x: 150, y: 150 })
  await placeComment(workspace, at.x, at.y, 'first note')
  expect(pins()).toHaveLength(1)
  expect(items()).toHaveLength(1)
  // The new thread opens with its reply box ready.
  expect(thread()).not.toBeNull()
  expect(document.activeElement).toBe(composerNamed('Reply'))
})

test('Mod+K in a reply adds a link, not the command palette', async () => {
  const { workspace: ws } = await withFirstComment()
  const palette = reactive({
    open: false,
    'onUpdate:open': (open: boolean) => {
      palette.open = open
    }
  })
  const mounted = await mountInStore(CommandPalette, palette, ws.store)
  try {
    const reply = expectDefined(composerNamed('Reply'), 'reply')
    expect(document.activeElement).toBe(reply)
    const event = pressKey(reply, 'KeyK', {
      key: 'k',
      [modKey() === 'Meta' ? 'metaKey' : 'ctrlKey']: true
    })
    await ws.settle()
    expect(event.defaultPrevented).toBe(true)
    expect(reply.value).toBe('<url>')
    expect(palette.open).toBe(false)
    expect(document.querySelector('[role=dialog][aria-label="Command palette"]')).toBeNull()
  } finally {
    mounted.unmount()
  }
})

test('replies keep line breaks and Escape closes the thread before leaving the tool', async () => {
  const { workspace: ws } = await withFirstComment()
  const reply = expectDefined(composerNamed('Reply'), 'reply')
  typeIntoInput(reply, 'one')
  // Shift+Enter starts a line, as in a text field, and sends nothing.
  const lineBreak = pressKey(reply, 'Enter', { shiftKey: true })
  expect(lineBreak.defaultPrevented).toBe(false)
  expect(messages()).toHaveLength(1)
  typeIntoInput(reply, 'one\ntwo')
  await ws.settle()
  pressKey(reply, 'Enter')
  await until(() => messages().length === 2)
  expect(
    readComments(ws.store.graph).map((entry) => entry.replies.map((item) => item.text))
  ).toEqual([['one\ntwo']])

  pressKey(expectDefined(composerNamed('Reply'), 'reply'), 'Escape')
  await ws.settle()
  expect(thread()).toBeNull()
  expect(pressed(commentTool())).toBe('true')
  ws.keys.press('Escape', 'Escape')
  await ws.settle()
  expect(ws.store.state.activeTool).toBe('SELECT')
  expect(pressed(moveTool())).toBe('true')
  expect(pins()).toHaveLength(1)
})

test('Shift+C hides pins outside the Comment tool', async () => {
  const { workspace: ws } = await withFirstComment()
  ws.keys.press('Escape', 'Escape')
  ws.keys.press('Escape', 'Escape')
  await ws.settle()
  expect(pressed(moveTool())).toBe('true')

  ws.keys.press('C', 'KeyC', { shiftKey: true })
  await ws.settle()
  expect(pins()).toHaveLength(0)
  commentTool().click()
  await ws.settle()
  expect(pins()).toHaveLength(1)
  ws.keys.press('Escape', 'Escape')
  await ws.settle()
  expect(pins()).toHaveLength(0)
  ws.keys.press('C', 'KeyC', { shiftKey: true })
  await ws.settle()
  expect(pins()).toHaveLength(1)
})

test('the list searches and resolves threads', async () => {
  const { workspace: ws } = await withFirstComment()
  // A click on the canvas first closes the open thread; the next one places a comment.
  pressKey(expectDefined(composerNamed('Reply'), 'reply'), 'Escape')
  await ws.settle()
  const second = onScreen(ws.store, { x: 260, y: 210 })
  await placeComment(ws, second.x, second.y, 'second note')
  ws.keys.press('Escape', 'Escape')
  await ws.settle()
  expect(items()).toHaveLength(2)

  const search = expectDefined(
    list()?.querySelector<HTMLInputElement>('input[type=search]'),
    'search field'
  )
  typeIntoInput(search, 'second')
  await ws.settle()
  expect(items()).toHaveLength(1)
  typeIntoInput(search, '')
  await ws.settle()
  expect(items()).toHaveLength(2)

  const [first] = items()
  expectDefined(
    first.querySelector<HTMLElement>('[data-command="comment-resolve"]'),
    'Resolve'
  ).click()
  await ws.settle()
  expect(items()).toHaveLength(1)
  expect(pins()).toHaveLength(1)
  expect(useComments().listShowResolved.value).toBe(false)
})
