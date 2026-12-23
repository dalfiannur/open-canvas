import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

import { OpenPencilAPI } from '@open-pencil/core/openpencil-api'
import { readSpecMarkdown } from '@open-pencil/core/specs'
import { expectDefined } from '@open-pencil/test-support/assert'

import { documentChat, overrideDocumentChatTransports } from '@/app/ai/chat/document'
import { createToolLoopTransport } from '@/app/ai/transports/tool-loop'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createEditorStore } from '@/app/editor/session/create'

import { MOCK_USAGE } from '#tests/helpers/chat/usage'
import {
  allByTestId,
  byTestId,
  mountChat,
  submitComposer,
  unmountChat,
  waitFor,
  type MountedChat
} from '#tests/helpers/components/chat/panel'
import { openPopup } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { optionMatching } from '#tests/helpers/components/query'
import { controlNamed, click } from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(uninstallDom)

let chat: MountedChat | undefined
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
})

type PromptMessage = { role: string; content: unknown }

const textOf = (message: PromptMessage | undefined): string =>
  Array.isArray(message?.content)
    ? message.content.map((part: { text?: string }) => part.text ?? '').join('')
    : String(message?.content ?? '')

/**
 * A model that creates a frame named `Card` with `render`, then answers "Done"; in Plan mode, which
 * offers `create_spec` and no `render`, it writes a plan spec instead. It keeps the text of the
 * latest request it was asked.
 */
function scriptedModel() {
  const requests: string[] = []
  let calls = 0
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt, tools = [] }) => {
      const offered = new Set(tools.map((tool) => tool.name))
      const planning = offered.has('create_spec') && !offered.has('render')
      const answering = prompt.at(-1)?.role === 'tool'
      if (!answering) requests.push(textOf(prompt.findLast((message) => message.role === 'user')))
      const id = `call-${++calls}`
      const finish = (unified: 'stop' | 'tool-calls') => ({
        type: 'finish' as const,
        finishReason: { unified, raw: undefined },
        usage: MOCK_USAGE
      })
      const stream = <Chunk>(chunks: Chunk[]) =>
        simulateReadableStream({ initialDelayInMs: null, chunkDelayInMs: null, chunks })
      if (answering) {
        return {
          stream: stream([
            { type: 'text-start' as const, id },
            { type: 'text-delta' as const, id, delta: 'Done' },
            { type: 'text-end' as const, id },
            finish('stop')
          ])
        }
      }
      const call = planning
        ? { toolName: 'create_spec', input: { markdown: '# Plan\n\n1. Add a card\n' } }
        : { toolName: 'render', input: { jsx: '<Frame name="Card" w={120} h={80} />' } }
      return {
        stream: stream([
          {
            type: 'tool-call' as const,
            toolCallId: id,
            toolName: call.toolName,
            input: JSON.stringify(call.input)
          },
          finish('tool-calls')
        ])
      }
    }
  })
  return { model, requests }
}

const layerNames = (store: ReturnType<typeof createEditorStore>): string[] =>
  store.graph.getChildren(store.state.currentPageId).map((node) => node.name)

test('Plan mode writes the plan as a spec, and Build sends it back as the person edits it', async () => {
  const store = createEditorStore()
  chat = await mountChat({ store })
  const { model, requests } = scriptedModel()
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

  await openPopup(chat, controlNamed('combobox', 'Mode: Build'))
  await click(chat, optionMatching(document.body, /^Plan/))
  await submitComposer(chat, 'Plan a card')

  // The plan is a spec on the canvas, and nothing else changed.
  const plan = await waitFor(chat, () => byTestId(chat?.root ?? document.body, 'chat-plan'))
  const spec = expectDefined(
    store.graph.getChildren(store.state.currentPageId).find((node) => node.type === 'SPEC'),
    'plan spec'
  )
  expect(await readSpecMarkdown(store.graph, spec)).toContain('1. Add a card')
  expect(layerNames(store)).not.toContain('Card')
  expect(controlNamed('combobox', 'Mode: Plan')).toBeDefined()

  // The person rewrites the plan on the canvas before building it.
  await new OpenPencilAPI(makeFigmaFromStore(store)).setSpecMarkdown(
    spec.id,
    '# Plan\n\n1. Add a pricing card\n'
  )
  const build = [...plan.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === 'Build'
  )
  expectDefined(build, 'Build button').click()

  // Build leaves Plan mode, names the spec, and gives the model the plan as it reads now.
  await waitFor(chat, () => layerNames(store).includes('Card'))
  expect(controlNamed('combobox', 'Mode: Build')).toBeDefined()
  const user = allByTestId(chat.root, 'chat-message-user').at(-1)
  expect(
    user?.querySelector('[data-slot="chat-reference"][data-reference-kind="node"]')
  ).not.toBeNull()
  expect(user?.textContent).not.toContain('Add a pricing card')
  const request = expectDefined(requests.at(-1), 'model request')
  expect(request).toContain('1. Add a pricing card')
  expect(request).not.toContain('1. Add a card')
})
