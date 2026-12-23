import { EditorView } from '@codemirror/view'
import type { ChatTransport, UIMessage } from 'ai'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit, setCanvasKitLocator } from '@open-pencil/core/canvaskit'
import { AI_PROVIDERS } from '@open-pencil/core/constants'
import { expectDefined } from '@open-pencil/test-support/assert'

import { overrideDocumentChatTransports } from '@/app/ai/chat/document'
import { setAPIKey } from '@/app/ai/chat/storage'
import {
  createModelProfileDraft,
  saveModelProfileDraft,
  setModelRoleAssignment
} from '@/app/ai/models'
import { setActiveEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import ChatPanel from '@/components/chat/ChatPanel.vue'

import { mockChatTransport } from '#tests/helpers/chat/mock-transport'
import { settleFully, wait } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

/** Makes OpenRouter the Design model, with a key saved, as the settings dialog does. */
export async function configureChat(key = 'sk-or-test-key-12345'): Promise<void> {
  const draft = createModelProfileDraft()
  const profile = saveModelProfileDraft({
    ...draft,
    providerID: 'openrouter',
    name: 'Claude Sonnet',
    modelID: expectDefined(AI_PROVIDERS.find((provider) => provider.id === 'openrouter'))
      .defaultModel,
    customBaseURL: '',
    sourceConnectionId: null
  })
  setModelRoleAssignment('design', profile.id)
  await setAPIKey(key)
}

/** The mock model (`mockChatTransport`) as a test holds it. */
export interface MockChatTransport {
  factory: () => ChatTransport<UIMessage>
  /** The text of the latest request's user message. */
  lastRequest(): string
  /** Lets a "paused stream" go on with its second half. */
  continuePaused(): void
}

/** The chat's stand-in model, the same one the browser specs inject, answering in this process. */
export function createMockTransport(): MockChatTransport {
  let latest = ''
  let resume: (() => void) | null = null
  return {
    factory: mockChatTransport({
      origin: 'http://localhost',
      record: (text) => {
        latest = text
      },
      whenContinued: (next) => {
        resume = next
      }
    }),
    lastRequest: () => latest,
    continuePaused() {
      resume?.()
      resume = null
    }
  }
}

export interface MountedChat extends MountedComponent {
  transport: MockChatTransport
}

/**
 * The AI panel of a tab, with a model and key configured and the mock transport answering. Call
 * `unmountChat` when done: it restores the app's own transport.
 */
export async function mountChat(
  options: { store?: EditorStore; configured?: boolean; ready?: boolean; mock?: boolean } = {}
): Promise<MountedChat> {
  const transport = createMockTransport()
  // A test of the real transport leaves it in place.
  if (options.mock ?? true) overrideDocumentChatTransports(transport.factory)
  if (options.configured ?? true) await configureChat()
  const store = options.store ?? createEditorStore()
  // What the chat's run state reads, as the app sets it for the tab in front.
  setActiveEditorStore(store)
  const mounted = await mountInStore(ChatPanel, {}, store)
  await settleFully(mounted)
  if (options.ready ?? options.configured ?? true) {
    // The field waits while the conversation history loads.
    await waitFor(mounted, () => mounted.root.querySelector('.cm-content:not([aria-disabled])'))
  }
  return { ...mounted, transport }
}

/** Unmounts the panel and hands the chats back their own transport. */
export function unmountChat(chat: MountedComponent): void {
  chat.unmount()
  overrideDocumentChatTransports(null)
}

/** The element marked `data-test-id`. */
export function byTestId(root: ParentNode, id: string): HTMLElement | undefined {
  return root.querySelector<HTMLElement>(`[data-test-id=${JSON.stringify(id)}]`) ?? undefined
}

/** The elements marked `data-test-id`. */
export function allByTestId(root: ParentNode, id: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`[data-test-id=${JSON.stringify(id)}]`)]
}

/** The CodeMirror view of the message field. */
export function composerView(root: ParentNode): EditorView {
  const content = expectDefined(root.querySelector<HTMLElement>('.cm-content'), 'composer')
  return expectDefined(
    EditorView.findFromDOM(content.closest<HTMLElement>('.cm-editor') ?? (root as HTMLElement)),
    'composer view'
  )
}

/** Types `text` into the message field, replacing what it holds. */
export async function writeComposer(chat: MountedComponent, text: string): Promise<void> {
  const view = composerView(chat.root)
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
    selection: { anchor: text.length }
  })
  await chat.settle()
}

/** Presses `key` in the message field, as a keyboard does. */
export async function pressComposerKey(
  chat: MountedComponent,
  key: string,
  init: KeyboardEventInit = {}
): Promise<void> {
  const content = expectDefined(chat.root.querySelector('.cm-content'), 'composer content')
  const event = { key, code: key, bubbles: true, cancelable: true, ...init }
  content.dispatchEvent(new KeyboardEvent('keydown', event))
  content.dispatchEvent(new KeyboardEvent('keyup', event))
  await chat.settle()
}

/** Calls `ready` until it returns something, for what the chat does on its own time. */
export async function waitFor<T>(
  chat: MountedComponent,
  ready: () => T | null | undefined | false,
  timeout = 15_000
): Promise<T> {
  const deadline = Date.now() + timeout
  for (;;) {
    await chat.settle()
    const found = ready()
    if (found) return found
    if (Date.now() > deadline) throw new Error('Timed out waiting for the chat')
    await wait(10)
  }
}

/**
 * Opens the conversation history. Its trigger takes no press while the history loads, which a
 * chat mounted without a provider does not wait for.
 */
export async function openChatHistory(chat: MountedComponent): Promise<void> {
  await waitFor(chat, () => {
    const trigger = button(chat.root, 'Conversation history')
    if (trigger.getAttribute('aria-expanded') === 'true') return true
    if (!trigger.disabled) trigger.click()
    return false
  })
  await settleFully(chat)
}

/**
 * Widens the open history to every document's chats and returns the row of `title` once the
 * list, read from storage, shows it.
 */
export async function chatInAllDocuments(
  chat: MountedComponent,
  title: string
): Promise<HTMLElement> {
  button(document.body, 'All documents').click()
  return waitFor(chat, () =>
    [
      ...document.body.querySelectorAll<HTMLElement>('[aria-label="Conversation history"] button')
    ].find((row) => row.textContent.includes(title))
  )
}

/** Writes `text` and presses Enter. */
export async function submitComposer(chat: MountedComponent, text: string): Promise<void> {
  await writeComposer(chat, text)
  await pressComposerKey(chat, 'Enter')
}

/** A tab's store with a canvas renderer, so layers a message mentions can be drawn as previews. */
export async function chatStoreWithCanvas(): Promise<EditorStore> {
  const store = createEditorStore()
  // With a window installed the app looks for its files at the site root; they are beside the package.
  setCanvasKitLocator((file) => new URL(file, import.meta.resolve('@open-pencil/canvaskit')).href)
  const ck = await getCanvasKit()
  const surface = ck.MakeSurface(1, 1)
  if (!surface) throw new Error('Failed to create CanvasKit surface')
  store.setCanvasKit(ck, new SkiaRenderer(ck, surface))
  return store
}
