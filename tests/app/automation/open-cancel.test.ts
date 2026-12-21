import { afterEach, describe, expect, test, vi } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { untilAborted } from '@open-pencil/std/timing'
import { expectDefined } from '@open-pencil/test-support/assert'

import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers'
import { automationFiles } from '@/app/automation/bridge/server'
import * as htmlImporter from '@/app/document/io/importer'
import {
  createTab,
  getActiveStore,
  getActiveTabId,
  getTabsSnapshot,
  switchTab,
  type Tab
} from '@/app/tabs'

import {
  acknowledgePresentation,
  settle,
  useAutomationHandlerGlobals,
  type AutomationResponse
} from '#tests/helpers/automation/handlers'
import { fetchAnswering, removeAllTabs, until } from '#tests/helpers/components/app-shell'

// Before the globals' own hook: closing a tab cancels the frames it waits for.
afterEach(removeAllTabs)
useAutomationHandlerGlobals()

const { handleRequest } = createAutomationCommandHandlers(
  makeFigmaFromStore,
  automationFiles('ws://mcp.test', 'token')
)

/** An automation call as the bridge makes it, with the signal it cancels the call by. */
function openDocument(path: string, signal?: AbortSignal) {
  return handleRequest(getActiveStore(), 'open_document', { path }, signal) as Promise<
    AutomationResponse & { result: { opened?: boolean } }
  >
}

/** What the server sends for a file; the document read from it is a stub below. */
const bytes = new Uint8Array([1, 2, 3])

/** A server answer that waits to be released and fails once its request is aborted, as a fetch does. */
function holdDownload() {
  const started = Promise.withResolvers<true>()
  const release = Promise.withResolvers<true>()
  const fetch = vi.spyOn(globalThis, 'fetch')
  fetch.mockImplementationOnce(
    fetchAnswering((_url, init) => {
      const answer = Promise.withResolvers<Response>()
      started.resolve(true)
      const signal = expectDefined(init?.signal, 'fetch signal')
      signal.addEventListener('abort', () => answer.reject(signal.reason as Error), { once: true })
      void release.promise.then(() => answer.resolve(new Response(bytes)))
      return answer.promise
    })
  )
  fetch.mockImplementation(fetchAnswering(() => Promise.resolve(new Response(bytes))))
  return { started: started.promise, release: () => release.resolve(true) }
}

/** Serves the file from the server at once, and holds the read of the document from its bytes. */
function holdDocumentRead() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    fetchAnswering(() => Promise.resolve(new Response(bytes)))
  )
  const started = Promise.withResolvers<true>()
  const ready = Promise.withResolvers<true>()
  vi.spyOn(figModule, 'readFigFile').mockImplementation(async (_file, options) => {
    started.resolve(true)
    await (options?.signal ? untilAborted(ready.promise, options.signal) : ready.promise)
    return new SceneGraph()
  })
  return { started: started.promise, release: () => ready.resolve(true) }
}

const tabNamed = (name: string): Tab | undefined =>
  getTabsSnapshot().find((tab) => tab.store.state.documentName === name)

const documentTabs = () => getTabsSnapshot().filter((tab) => tab.kind === 'document')

function edited(): Tab {
  const tab = createTab()
  tab.store.createShape('RECTANGLE', 100, 100, 40, 40)
  return tab
}

describe('cancelling an automation open', () => {
  test('cancels its download and retries the same file', async () => {
    const original = edited()
    const download = holdDownload()
    vi.spyOn(figModule, 'readFigFile').mockResolvedValue(new SceneGraph())
    const controller = new AbortController()

    const first = openDocument('/plan.fig', controller.signal)
    void first.catch(() => undefined)
    await download.started
    controller.abort(new Error('The MCP call timed out and was cancelled'))
    await expect(first).rejects.toThrow('cancelled')
    expect(tabNamed('plan')).toBeUndefined()
    expect(getActiveTabId()).toBe(original.id)
    download.release()

    const retry = await settle(openDocument('/plan.fig'))
    expect(retry).toMatchObject({ ok: true, result: { opened: true } })
    expect(getActiveStore().state.documentName).toBe('plan')
    expect(getTabsSnapshot().map(({ id }) => id)).toContain(original.id)
  })

  test('leaves a reused empty tab ready for another file', async () => {
    const empty = createTab()
    const held = holdDocumentRead()
    const controller = new AbortController()

    const first = openDocument('/plan.fig', controller.signal)
    void first.catch(() => undefined)
    try {
      await held.started
      expect(documentTabs()).toHaveLength(1)
      controller.abort(new Error('cancelled'))
      await expect(first).rejects.toThrow('cancelled')
      expect(documentTabs().map(({ store }) => store.state.documentName)).toEqual(['Untitled'])
    } finally {
      held.release()
    }

    const retry = await settle(openDocument('/plan.fig'))
    expect(retry).toMatchObject({ ok: true, result: { opened: true } })
    expect(documentTabs().map(({ id }) => id)).toEqual([empty.id])
    expect(getActiveStore().state.documentName).toBe('plan')
  })

  test('cancelling the first caller leaves a shared open running', async () => {
    const original = edited()
    const held = holdDocumentRead()
    const first = new AbortController()

    const firstOpen = openDocument('/plan.fig', first.signal)
    void firstOpen.catch(() => undefined)
    await held.started
    const plan = expectDefined(tabNamed('plan'), 'plan tab')
    expect(getActiveTabId()).toBe(plan.id)
    switchTab(original.id)
    const secondOpen = openDocument('/plan.fig')
    void secondOpen.catch(() => undefined)
    await until(() => getActiveTabId() === plan.id)

    first.abort(new Error('first caller cancelled'))
    await expect(firstOpen).rejects.toThrow('first caller cancelled')
    expect(getActiveTabId()).toBe(plan.id)
    held.release()
    expect(await settle(secondOpen)).toMatchObject({ ok: true, result: { opened: true } })
    expect(getTabsSnapshot().filter((tab) => tab.store.state.documentName === 'plan')).toHaveLength(
      1
    )
  })
})

/**
 * Holds the frames the opening tab waits for once its imported page is in, which is when the
 * canvas would present it, until `release`.
 */
function holdImportedPageFrame(pageName: string) {
  const frame = globalThis.requestAnimationFrame
  const cancel = globalThis.cancelAnimationFrame
  const held = new Map<number, FrameRequestCallback>()
  const waiting = Promise.withResolvers<true>()
  let nextId = -1
  globalThis.requestAnimationFrame = (callback) => {
    if (getActiveStore().graph.getPages()[0]?.name !== pageName) return frame(callback)
    const id = nextId--
    held.set(id, callback)
    waiting.resolve(true)
    return id
  }
  globalThis.cancelAnimationFrame = (id) => {
    if (id < 0) held.delete(id)
    else cancel(id)
  }
  return {
    waiting: waiting.promise,
    release() {
      globalThis.requestAnimationFrame = frame
      globalThis.cancelAnimationFrame = cancel
      for (const callback of held.values()) frame(callback)
      held.clear()
    }
  }
}

describe('cancelling an HTML open during presentation', () => {
  /** The first page the laid-out HTML gives, named for the file as an import names it. */
  function importedGraph(): SceneGraph {
    const graph = new SceneGraph()
    graph.addPage('interrupted')
    graph.deleteNode(expectDefined(graph.getPages()[0]).id)
    return graph
  }

  test.each([
    { reuse: false, keepsImport: false, outcome: 'closes an unedited import tab' },
    { reuse: true, keepsImport: false, outcome: 'restores an empty tab it reused' },
    { reuse: false, keepsImport: true, outcome: 'keeps an imported tab with a collection edit' }
  ])('$outcome', async ({ reuse, keepsImport }) => {
    // Laying HTML out takes a browser engine; the open under test starts once the layers exist.
    vi.spyOn(htmlImporter, 'buildHTMLLayers').mockImplementation(async () => importedGraph())
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      fetchAnswering(() =>
        Promise.resolve(
          new Response('<div style="width:80px">Example</div>', {
            headers: { 'content-type': 'text/html' }
          })
        )
      )
    )
    const original = reuse ? createTab() : edited()
    const originalPage = original.store.state.currentPageId
    const controller = new AbortController()
    const held = holdImportedPageFrame('interrupted')

    const opening = openDocument('/interrupted.html', controller.signal)
    void opening.catch(() => undefined)
    // The imported page is in the tab, and waits for the canvas to present it.
    await held.waiting
    const imported = expectDefined(tabNamed('interrupted'), 'imported tab')
    if (keepsImport) {
      imported.store.recordEdit({ label: 'Add collection' }, () =>
        imported.store.graph.createCollection('New tokens')
      )
    }
    controller.abort(new Error('cancelled'))
    await expect(opening).rejects.toThrow('cancelled')
    held.release()
    await settle(Promise.resolve(), acknowledgePresentation)

    if (keepsImport) {
      expect(getTabsSnapshot()).toContain(imported)
      expect(getActiveTabId()).toBe(imported.id)
      expect(
        [...imported.store.graph.variableCollections.values()].map(({ name }) => name)
      ).toContain('New tokens')
    } else {
      expect(tabNamed('interrupted')).toBeUndefined()
      expect(getActiveTabId()).toBe(original.id)
      expect(original.store.state.documentName).toBe('Untitled')
      expect(original.store.state.currentPageId).toBe(originalPage)
    }
  })
})
