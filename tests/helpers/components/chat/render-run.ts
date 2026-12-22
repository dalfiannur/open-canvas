import { afterAll, afterEach, beforeAll } from 'bun:test'

import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { watch } from 'vue'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'

import { documentChat, overrideDocumentChatTransports } from '@/app/ai/chat/document'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { createToolLoopTransport } from '@/app/ai/transports/tool-loop'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { closeTab, createTab } from '@/app/tabs'

import {
  createRenderStreamModel,
  type RenderStreamScenario
} from '#tests/helpers/chat/render-stream/model'
import { MOCK_USAGE } from '#tests/helpers/chat/usage'
import {
  allByTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat/panel'

/**
 * Loaded before a test installs its DOM: with a `document`, CanvasKit looks for its wasm on a
 * server instead of on disk.
 */
const ck = await getCanvasKit()
// The bundled fonts are fetched once and kept, so the renderers a test makes find them loaded.
const fontLoader = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
await fontLoader.loadFonts()
fontLoader.destroy()

/** An editor whose document is on screen in a real canvas, which the run's previews are drawn on. */
export async function storeWithCanvas(): Promise<EditorStore> {
  const store = createEditorStore()
  const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
  await renderer.loadFonts()
  renderer.pageId = store.state.currentPageId
  store.setCanvasKit(ck, renderer)
  // The canvas draws the page the store shows, and reports its frame, so a page switch completes.
  watch(
    () => store.state.currentPageId,
    (pageId) => {
      renderer.pageId = pageId
      store.reportPresented({ renderVersion: Infinity, sceneVersion: Infinity })
    },
    { flush: 'sync' }
  )
  return store
}

/** The previews the canvas draws: those of the page on screen. */
export function previewKey(store: EditorStore): string {
  const keys: string[] = []
  for (const renderer of store.canvasRenderers) {
    for (const [key, preview] of renderer.transientPreviews) {
      if (preview.pageId === renderer.pageId) keys.push(key)
    }
  }
  return keys.join(',')
}

/** Children of `pageId`, or of the page on screen, and whether undo is available. */
export function documentState(store: EditorStore, pageId = store.state.currentPageId) {
  return { children: store.graph.getNode(pageId)?.childIds ?? [], undo: store.undo.canUndo }
}

/** Has the chat's next replies come from `scenario`'s model, run by the app's own tool loop. */
export function installRenderStream(store: EditorStore, scenario: RenderStreamScenario) {
  const { model, ...controls } = createRenderStreamModel(scenario)
  // Spec tools are off in the chat by default; turn the scenario's on, as Settings does.
  if (scenario.tool && scenario.tool !== 'render')
    aiToolOverrides.value = { ...aiToolOverrides.value, [scenario.tool]: true }
  overrideDocumentChatTransports(() =>
    createToolLoopTransport({
      store,
      model,
      providerID: 'openrouter',
      effectiveModelID: 'streaming-jsx',
      maxOutputTokens: 4096,
      thinkingLevel: () => 'default'
    })
  )
  return controls
}

/** Turns the spec tools back off and the chat back to the app's own transport. */
export function resetRenderStream(): void {
  aiToolOverrides.value = {}
  overrideDocumentChatTransports(null)
}

/**
 * Has the chat's replies come from the app's tool loop and a scripted model: each request has
 * `render` create a frame named `Card`, then answers "Done". The text of the latest request, with
 * the notes the model alone reads, is `lastRequest()`.
 */
export function installScriptedToolLoop(store: EditorStore) {
  let calls = 0
  let lastRequest = ''
  const textOf = (content: unknown) =>
    Array.isArray(content)
      ? content.map((part: { text?: string }) => part.text ?? '').join('')
      : String(content ?? '')
  const finish = (unified: 'stop' | 'tool-calls') => ({
    type: 'finish' as const,
    finishReason: { unified, raw: undefined },
    usage: MOCK_USAGE
  })
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const answering = prompt.at(-1)?.role === 'tool'
      if (!answering)
        lastRequest = textOf(prompt.findLast((entry) => entry.role === 'user')?.content)
      const id = `call-${++calls}`
      const render = {
        type: 'tool-call' as const,
        toolCallId: id,
        toolName: 'render',
        input: JSON.stringify({ jsx: '<Frame name="Card" w={120} h={80} />' })
      }
      return {
        stream: simulateReadableStream({
          initialDelayInMs: null,
          chunkDelayInMs: null,
          chunks: [
            { type: 'stream-start' as const, warnings: [] },
            ...(answering
              ? [
                  { type: 'text-start' as const, id },
                  { type: 'text-delta' as const, id, delta: 'Done' },
                  { type: 'text-end' as const, id },
                  finish('stop')
                ]
              : [render, finish('tool-calls')])
          ]
        })
      }
    }
  })
  overrideDocumentChatTransports(() =>
    createToolLoopTransport({
      store,
      providerID: 'openai',
      model,
      effectiveModelID: 'scripted',
      maxOutputTokens: 1000,
      thinkingLevel: () => 'default',
      planMode: () => documentChat(store).choices.planMode.value
    })
  )
  return { lastRequest: () => lastRequest }
}

class StandInFontFace {
  load() {
    return Promise.reject(new Error('The window loads no fonts'))
  }
}

type RenderStream = ReturnType<typeof installRenderStream>

/**
 * Chats over a canvas whose replies stream tool input in `useStreamingChat()`'s tests, each
 * cleaned up after the test: the stream ended, the tab closed, the chat unmounted.
 */
export function useStreamingChat() {
  // The window has no FontFace, which the canvas's fonts register their faces with.
  beforeAll(() => {
    Object.defineProperty(globalThis, 'FontFace', { configurable: true, value: StandInFontFace })
  })
  afterAll(() => {
    Reflect.deleteProperty(globalThis, 'FontFace')
  })
  let chat: MountedChat | undefined
  let tabId: string | undefined
  let stream: RenderStream | undefined
  afterEach(() => {
    stream?.dispose()
    if (tabId) closeTab(tabId, 'discard')
    if (chat) unmountChat(chat)
    chat = undefined
    tabId = undefined
    stream = undefined
    resetRenderStream()
  })

  /** The AI panel of a tab over `store`, whose next reply streams `scenario`. */
  async function open(scenario: RenderStreamScenario, store?: EditorStore) {
    const shown = store ?? (await storeWithCanvas())
    const panel = await mountChat({ store: shown })
    chat = panel
    tabId = createTab(shown).id
    const controls = installRenderStream(shown, scenario)
    stream = controls
    return { store: shown, panel, stream: controls }
  }

  /** Sends `text` and waits until the model has been asked. */
  async function startReply(text: string) {
    if (!chat || !stream) throw new Error('Open the chat first')
    await submitComposer(chat, text)
    const started = stream
    await waitFor(chat, () => started.ready())
  }

  /** Lets the model write up to its next pause, and waits for a preview other than `before`. */
  async function advance(before = '') {
    if (!chat || !stream) throw new Error('Open the chat first')
    stream.advance()
    const { store } = chat
    await waitFor(chat, () => previewKey(store) !== before)
  }

  /** Waits for the reply the tool's run ends with. */
  async function repliedRendered() {
    if (!chat) throw new Error('Open the chat first')
    await waitFor(chat, () =>
      allByTestId(chat?.root ?? document.body, 'chat-message-assistant')
        .at(-1)
        ?.textContent?.includes('Rendered.')
    )
  }

  return { open, startReply, advance, repliedRendered }
}
