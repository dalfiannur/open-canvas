import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { StorageDocument } from '@/app/integrations/storage'
import { recentDocuments, rememberRecentStorageDocument } from '@/app/recent-files'
import { openRecentDocument } from '@/app/recent-files/workspace'
import { evictLocalFigCache } from '@/app/storage/cache-eviction'
import { createMemoryLocalCanvasStore, type LocalCanvasStore } from '@/app/storage/local-store'
import { resetLocalCanvasStoreForTests } from '@/app/storage/local-store/store'
import {
  createMemoryOutbox,
  getOutbox,
  kickSyncEngine,
  resetOutboxForTests
} from '@/app/storage/sync'
import { isParkedJob } from '@/app/storage/sync/types'
import { deleteStoredDocument } from '@/app/storage/workspace/delete'
import { createStorageWorkspaceSource } from '@/app/storage/workspace/source'
import { closeTab, getActiveStore, getTabsSnapshot, openStorageDocumentInNewTab } from '@/app/tabs'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'

/** Where an older version kept documents, with a provider this build does not have. */
const REMOVED = { providerId: 'openpencil-cloud', profileId: 'server' }

// Opening a document waits for the page's frames, which nothing draws here.
useAutomationHandlerGlobals()

let store: LocalCanvasStore
let fig: Uint8Array
let recentBefore: typeof recentDocuments.value

beforeEach(async () => {
  recentBefore = recentDocuments.value
  recentDocuments.value = []
  store = createMemoryLocalCanvasStore()
  resetLocalCanvasStoreForTests(store)
  resetOutboxForTests(createMemoryOutbox())
  const graph = new SceneGraph()
  graph.createNode('RECTANGLE', graph.getPages()[0].id, { name: 'Poster' })
  fig = await exportFigFile(graph)
  // One document sent before, and one whose last edits never were.
  await store.writeCanvas({
    ...REMOVED,
    id: 'sent',
    name: 'Sent',
    figBytes: fig,
    syncStatus: 'synced'
  })
  const unsent = await store.writeCanvas({
    ...REMOVED,
    id: 'unsent',
    name: 'Unsent',
    figBytes: fig,
    syncStatus: 'pending'
  })
  await getOutbox().enqueue({
    canvasId: unsent.id,
    type: 'putCanvas',
    revision: unsent.revision
  })
})

afterEach(() => {
  recentDocuments.value = recentBefore
  resetLocalCanvasStoreForTests()
  resetOutboxForTests()
})

async function listed(): Promise<StorageDocument[]> {
  return (await createStorageWorkspaceSource(() => undefined).refresh()) ?? []
}

test('documents of a removed provider stay listed and kept, unsent ones included', async () => {
  while (!(await getOutbox().list()).every(isParkedJob)) {
    await kickSyncEngine()
    await Bun.sleep(1)
  }
  await evictLocalFigCache(new Set(), 0)

  const documents = await listed()
  expect(documents.map(({ id, name }) => [id, name]).toSorted()).toEqual([
    ['sent', 'Sent'],
    ['unsent', 'Unsent']
  ])
  for (const document of documents) expect(document.location).toEqual(REMOVED)
  expect(await store.readFig('sent')).toEqual(fig)
  expect(await store.readFig('unsent')).toEqual(fig)
  expect((await getOutbox().list()).map((job) => job.canvasId)).toEqual(['unsent'])
})

test('opens one from Home or Recents as unsaved work of no place, leaving the copy kept', async () => {
  rememberRecentStorageDocument({ ...REMOVED, documentId: 'sent' }, 'Sent', 'design')
  const unsent = expectDefined((await listed()).find((document) => document.id === 'unsent'))

  const opened = await settle(openStorageDocumentInNewTab(unsent, unsent.location))

  expect(opened.state.documentName).toBe('Unsent')
  expect(opened.getStorageBinding()).toBeNull()
  expect(opened.hasUnsavedChanges()).toBe(true)
  const [page] = opened.graph.getPages()
  expect(opened.graph.getChildren(page.id).map((node) => node.name)).toEqual(['Poster'])
  const sent = expectDefined(recentDocuments.value.find((document) => document.name === 'Sent'))
  await settle(openRecentDocument(sent))
  expect(getActiveStore().state.documentName).toBe('Sent')
  expect(await store.readFig('sent')).toEqual(fig)
  expect(await store.readFig('unsent')).toEqual(fig)
  for (const tab of getTabsSnapshot()) await closeTab(tab.id, 'discard')
})

test('only deleting one removes its copy and its queued upload', async () => {
  const unsent = expectDefined((await listed()).find((document) => document.id === 'unsent'))

  await deleteStoredDocument(unsent, unsent.location ?? REMOVED)

  expect((await listed()).map((document) => document.id)).toEqual(['sent'])
  expect(await getOutbox().list()).toEqual([])
})
