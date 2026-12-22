import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { compact } from 'es-toolkit'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { toast } from '@/app/shell/ui'

import {
  dragEvent,
  dragOntoChat,
  dropOverlay,
  imageFile
} from '#tests/helpers/components/chat/attachments'
import {
  allByTestId,
  byTestId,
  chatStoreWithCanvas,
  composerView,
  mountChat,
  pressComposerKey,
  unmountChat,
  waitFor,
  writeComposer,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import { clearToasts } from '#tests/helpers/toasts'

const PILOT = 'tests/fixtures/vectorize/pilot_avatar.png'
const PYTHON = 'tests/fixtures/vectorize/python_logo.png'
const PHOTO = () => imageFile(PILOT)

let chat: MountedChat
let store: EditorStore
beforeAll(installDom)
afterAll(uninstallDom)
beforeEach(async () => {
  store = await chatStoreWithCanvas()
  chat = await mountChat({ store })
})
afterEach(() => {
  unmountChat(chat)
  clearToasts()
})

function userMessage(): HTMLElement {
  return expectDefined(allByTestId(chat.root, 'chat-message-user').at(-1), 'user message')
}

function composerReferences(): string[] {
  return [...chat.root.querySelectorAll('.cm-content [data-slot="chat-reference"]')].map(
    (element) => element.textContent ?? ''
  )
}

function hasButton(root: ParentNode, name: string): boolean {
  return [...root.querySelectorAll('button')].some(
    (candidate) => candidate.getAttribute('aria-label') === name
  )
}

function drafts(): string[] {
  return compact([...chat.root.querySelectorAll('img')].map((image) => image.alt))
}

async function attach(...paths: string[]): Promise<void> {
  // The file dialog is the system's; what it hands over goes the same way as a drop.
  const files = await Promise.all(paths.map((path) => imageFile(path)))
  await dragOntoChat(chat, files)
  await waitFor(chat, () => drafts().length === files.length)
}

async function send(): Promise<void> {
  expectDefined(byTestId(chat.root, 'chat-send-button'), 'send').click()
  await chat.settle()
}

function node(name: string, fills: boolean) {
  return store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    name,
    width: 120,
    height: 80,
    ...(fills
      ? {
          fills: [
            { type: 'SOLID', color: { r: 0.2, g: 0.4, b: 0.9, a: 1 }, opacity: 1, visible: true }
          ]
        }
      : {})
  })
}

test('the selection button mentions the selected layers, which history shows', async () => {
  // Drawn, so the message can preview it: a layer with nothing to draw goes without a preview.
  const pinned = node('Pinned hero', true)
  store.select([pinned.id])
  await writeComposer(chat, 'Make ')
  button(chat.root, 'Mention the selected layers').click()
  await waitFor(chat, () => composerReferences().length)
  expect(composerReferences()).toEqual(['Pinned hero'])
  const view = composerView(chat.root)
  view.dispatch(view.state.replaceSelection('larger'))
  await pressComposerKey(chat, 'Enter')

  await waitFor(chat, () => allByTestId(chat.root, 'chat-message-user').length)
  expect(
    [...userMessage().querySelectorAll('[data-slot="chat-reference"]')].map((e) => e.textContent)
  ).toEqual(['Pinned hero'])
  await waitFor(chat, () => hasButton(userMessage(), 'View attachment Pinned hero'))
  expect(chat.transport.lastRequest()).toContain(encodeURIComponent(pinned.id))
})

test('image drafts can be attached and removed', async () => {
  await attach(PILOT, PYTHON)

  expect(drafts()).toEqual(['pilot_avatar.png', 'python_logo.png'])
  button(chat.root, 'Remove image pilot_avatar.png').click()
  await chat.settle()
  expect(drafts()).toEqual(['python_logo.png'])
  button(chat.root, 'Remove image python_logo.png').click()
  await chat.settle()
  expect(drafts()).toEqual([])
})

test('sent images and text appear immediately in history', async () => {
  await writeComposer(chat, 'Use these images for the new layout')
  await attach(PILOT, PYTHON)
  await send()

  await waitFor(chat, () => allByTestId(chat.root, 'chat-message-user').length)
  expect(userMessage().textContent).toContain('Use these images for the new layout')
  await waitFor(chat, () => hasButton(userMessage(), 'View attachment pilot_avatar.png'))
  expect(hasButton(userMessage(), 'View attachment python_logo.png')).toBe(true)
})

test('a mentioned layer sends with an image', async () => {
  store.select([node('Card', false).id])
  await writeComposer(chat, 'Use this reference ')
  button(chat.root, 'Mention the selected layers').click()
  await chat.settle()
  await attach(PILOT)
  await send()

  await waitFor(chat, () => allByTestId(chat.root, 'chat-message-user').length)
  expect(userMessage().textContent).toContain('Use this reference')
  expect(userMessage().textContent).not.toContain('[Referenced nodes')
})

test('images dropped anywhere on the chat attach', async () => {
  const files = [await PHOTO(), await imageFile(PYTHON)]
  expect(await dragOntoChat(chat, files, { drop: false })).toBe(true)
  expect(dropOverlay(chat)?.textContent).toContain('Drop images to attach')

  await dragOntoChat(chat, files)
  await waitFor(chat, () => !dropOverlay(chat))
  await waitFor(chat, () => drafts().length === 2)
  expect(drafts()).toEqual(['pilot_avatar.png', 'python_logo.png'])
})

test('a drag without images is left to the window', async () => {
  // The window still takes it, to open documents, but the chat does not offer to attach it.
  const notes = new File(['notes'], 'notes.txt', { type: 'text/plain' })
  await dragOntoChat(chat, [notes], { drop: false })
  expect(dropOverlay(chat)).toBeNull()
})

test('the drop overlay leaves with the drag even when the leave no longer lists the image', async () => {
  // Apps such as Yoink hand their files over late, so WebKit's leave event lists no items.
  await dragOntoChat(chat, [await PHOTO()], { drop: false })
  expect(dropOverlay(chat)).not.toBeNull()

  const panel = expectDefined(byTestId(chat.root, 'chat-panel'), 'panel')
  panel.dispatchEvent(dragEvent('dragleave', []))
  await waitFor(chat, () => !dropOverlay(chat))
})

test('a full message shows why more images cannot be dropped', async () => {
  await attach(PILOT, PYTHON, PILOT, PYTHON)
  const removeButtons = () =>
    [...chat.root.querySelectorAll('button')].filter((candidate) =>
      candidate.getAttribute('aria-label')?.startsWith('Remove image')
    )
  expect(removeButtons()).toHaveLength(4)

  const photo = [await PHOTO()]
  await dragOntoChat(chat, photo, { drop: false })
  expect(dropOverlay(chat)?.textContent).toContain('Up to 4 images per message')
  await dragOntoChat(chat, photo)
  await waitFor(chat, () => !dropOverlay(chat))
  expect(removeButtons()).toHaveLength(4)
  expect(toast.toasts.value.map((entry) => entry.message)).toContain('Up to 4 images per message')
})
