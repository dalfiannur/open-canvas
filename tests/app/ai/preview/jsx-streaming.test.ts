import 'fake-indexeddb/auto'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { presenceByPage } from '@/app/presence/registry'

import { byTestId, waitFor } from '#tests/helpers/components/chat/panel'
import {
  documentState,
  previewKey,
  storeWithCanvas,
  useStreamingChat
} from '#tests/helpers/components/chat/render-run'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

const opening =
  '<Frame name="Streaming card" w={280} h={180} bg="#20242f" flex="col" p={20} gap={12} rounded={16}><Text size={24} color="#ffffff">Streaming'
const closing = ' preview</Text><Rect w={240} h={36} bg="#9747ff" rounded={8}/></Frame>'
const scenario = {
  jsx: opening + closing,
  placement: { x: 80, y: 80 },
  pauseAfter: ['>Streaming', '</Frame>']
}

const { open, startReply, advance, repliedRendered } = useStreamingChat()

function agentCursor(store: EditorStore) {
  const cursor = store.state.presenceCursors.find((entry) => entry.kind === 'agent')
  return cursor
    ? {
        x: cursor.x,
        y: cursor.y,
        outlines: cursor.outline?.length ?? 0,
        selection: cursor.selection
      }
    : null
}

describe('streamed render JSX', () => {
  test('renders streamed JSX without document mutations, then commits once with undo', async () => {
    const { store, panel, stream } = await open(scenario)
    await startReply('Render a card')
    await advance()
    expect(documentState(store)).toEqual({ children: [], undo: false })

    const first = previewKey(store)
    await advance(first)
    expect(documentState(store)).toEqual({ children: [], undo: false })

    stream.complete()
    await repliedRendered()
    expect(stream.requestCount()).toBe(2)
    await waitFor(panel, () => previewKey(store) === '')
    const committed = documentState(store)
    expect(committed.children).toHaveLength(1)
    expect(committed.undo).toBe(true)
    store.undoAction()
    expect(documentState(store)).toEqual({ children: [], undo: false })
  })

  test('preserves a replacement target until completion and restores it on undo', async () => {
    const store = await storeWithCanvas()
    const original = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Placeholder',
      x: 80,
      y: 80,
      width: 280,
      height: 180
    })
    const { stream } = await open(
      { ...scenario, placement: { replace_id: original.id, x: 80, y: 80 } },
      store
    )

    await startReply('Replace the placeholder')
    await advance()
    expect(documentState(store)).toEqual({ children: [original.id], undo: false })
    stream.complete()
    await repliedRendered()
    // The replacement takes the placeholder's place and keeps its id, as replace_id promises.
    expect(documentState(store)).toEqual({ children: [original.id], undo: true })
    expect(store.graph.getNode(original.id)?.name).toBe('Streaming card')
    store.undoAction()
    expect(documentState(store)).toEqual({ children: [original.id], undo: false })
    expect(store.graph.getNode(original.id)?.name).toBe('Placeholder')
  })

  test('keeps the run and its preview on their page while the user views another', async () => {
    const { store, panel, stream } = await open(scenario)
    const current = store.state.currentPageId
    const added = store.graph.addPage('Other').id
    await startReply('Render a card')
    await advance()

    await store.switchPage(added)
    await panel.settle()
    expect(previewKey(store)).toBe('')
    expect(byTestId(panel.root, 'chat-stop-button')).toBeDefined()

    // Away from the run's page: the chat says where it works, and the page list marks it.
    const location = await waitFor(panel, () => byTestId(panel.root, 'chat-run-location'))
    expect(location.textContent).toContain('is working on “Page 1”')
    expect(
      presenceByPage(store)
        .get(current)
        ?.map((entry) => entry.kind)
    ).toEqual(['agent'])

    const goTo = expectDefined(
      [...location.querySelectorAll('button')].find((entry) =>
        entry.textContent?.includes('Go to page')
      ),
      'Go to page'
    )
    goTo.click()
    await waitFor(panel, () => previewKey(store) !== '')
    await waitFor(panel, () => store.state.currentPageId === current)
    // The renderer follows the page the store shows.
    expect(byTestId(panel.root, 'chat-run-location')).toBeUndefined()

    await store.switchPage(added)
    stream.complete()
    await repliedRendered()
    expect(documentState(store, current).children).toHaveLength(1)
    expect(documentState(store, added).children).toHaveLength(0)
    expect(store.state.currentPageId).toBe(added)
  })

  for (const outcome of ['cancel', 'error', 'disconnect'] as const) {
    test(`removes speculative JSX on ${outcome} without committing it`, async () => {
      const { store, panel, stream } = await open({
        ...scenario,
        outcome: outcome === 'error' ? 'provider-error' : 'render'
      })
      await startReply('Render a card')
      await advance()
      if (outcome === 'cancel') expectDefined(byTestId(panel.root, 'chat-stop-button')).click()
      else if (outcome === 'error') stream.complete()
      else stream.fail()
      await waitFor(panel, () => previewKey(store) === '')
      expect(documentState(store)).toEqual({ children: [], undo: false })
    })
  }

  test("the chat's agent moves through the streamed elements and outlines them", async () => {
    const { store, panel, stream } = await open(scenario)
    await startReply('Render a card')
    await advance()
    // The text streams first: the cursor sits at its trailing corner, inside the outlined card,
    // so the agent's name does not cover the text being written.
    await waitFor(panel, () => agentCursor(store)?.outlines === 2)
    const onText = agentCursor(store)
    expect(onText?.x).toBeGreaterThan(100)
    expect(onText?.y).toBeGreaterThan(100)

    stream.advance()
    // The last element to appear is the button bar below the text.
    await waitFor(panel, () => (agentCursor(store)?.y ?? 0) > 130)

    stream.complete()
    await repliedRendered()
    // Once the tool ran, the agent outlines the real layer instead of the preview.
    await waitFor(panel, () => (agentCursor(store)?.outlines ?? 0) === 0)
  })
})
