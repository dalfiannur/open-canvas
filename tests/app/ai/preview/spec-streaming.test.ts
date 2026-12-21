import 'fake-indexeddb/auto'
import { afterAll, beforeAll, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'

import { waitFor } from '#tests/helpers/components/chat-panel'
import {
  documentState,
  previewKey,
  storeWithCanvas,
  useStreamingChat
} from '#tests/helpers/components/chat-render-run'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

const markdown =
  '# Streaming spec\n\nThe first paragraph streams **in place** as the model writes it.\n\n' +
  '- One\n- Two\n- Three'

const { open, startReply, advance, repliedRendered } = useStreamingChat()

/** How many blocks each spec on the page draws. */
function specBlocks(store: EditorStore) {
  return store.graph
    .getChildren(store.state.currentPageId)
    .filter((node) => node.type === 'SPEC')
    .map((spec) => store.graph.getChildren(spec.id).length)
}

test('draws a new spec as its Markdown streams, then places it once', async () => {
  const { store, panel, stream } = await open({
    tool: 'create_spec',
    input: { x: 80, y: 80, width: 420, markdown },
    pauseAfter: ['**in place', '- One']
  })
  await startReply('Write a spec')
  await advance()
  expect(documentState(store)).toEqual({ children: [], undo: false })

  const first = previewKey(store)
  await advance(first)
  expect(documentState(store)).toEqual({ children: [], undo: false })

  stream.complete()
  await repliedRendered()
  await waitFor(panel, () => previewKey(store) === '')
  expect(specBlocks(store)).toEqual([3])
})

test("draws set_spec's Markdown over the spec it rewrites before it changes", async () => {
  const store = await storeWithCanvas()
  // A new spec starts as one heading.
  const { spec } = store.createSpec(store.state.currentPageId, { x: 80, y: 80 })
  store.clearSelection()
  store.undo.clear()
  const { panel, stream } = await open(
    { tool: 'set_spec', input: { id: spec.id, markdown }, pauseAfter: ['**in place'] },
    store
  )
  await startReply('Rewrite the spec')
  await advance()
  expect(documentState(store)).toEqual({ children: [spec.id], undo: false })
  expect(specBlocks(store)).toEqual([1])

  stream.complete()
  await repliedRendered()
  await waitFor(panel, () => previewKey(store) === '')
  expect(specBlocks(store)).toEqual([3])
})

test('draws a <Spec> written in render JSX as its Markdown streams', async () => {
  const { store, panel, stream } = await open({
    jsx: `<Spec x={80} y={80} markdown={${JSON.stringify(markdown)}} />`,
    pauseAfter: ['**in place', '- One']
  })
  await startReply('Write a spec')
  await advance()
  expect(documentState(store)).toEqual({ children: [], undo: false })

  const first = previewKey(store)
  await advance(first)

  stream.complete()
  await repliedRendered()
  await waitFor(panel, () => previewKey(store) === '')
  expect(specBlocks(store)).toEqual([3])
})
