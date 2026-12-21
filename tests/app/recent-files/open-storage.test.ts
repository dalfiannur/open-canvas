import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import { StorageDocumentNotFoundError, writeStoragePreference } from '@/app/integrations/storage'
import { documentFigKey } from '@/app/integrations/storage/namespace'
import { recentDocuments, type RecentStorageDocument } from '@/app/recent-files'
import { openRecentDocument } from '@/app/recent-files/workspace'
import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'
import { toast } from '@/app/shell/ui'
import { closeTab, createHomeTab, getActiveStore, getTabsSnapshot } from '@/app/tabs'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'
import { installMemoryBucket, type MemoryBucket } from '#tests/helpers/storage/bucket'
import { clearToasts } from '#tests/helpers/toasts'

useAutomationHandlerGlobals()

let uploads = 0
let DOCUMENT_ID = ''
/** What Recents keeps after an earlier open, with no copy on this device: reopening reads the bucket. */
let entry: RecentStorageDocument

let bucket: MemoryBucket
let restore: () => void
let recentBefore: typeof recentDocuments.value

beforeEach(async () => {
  // The document's bytes are read by Core's worker, which has no page to run in here.
  vi.spyOn(figModule, 'readFigFile').mockResolvedValue(new SceneGraph())
  ;({ bucket, restore } = installMemoryBucket())
  const fields = { endpoint: 'https://s3.example.com', bucket: 'designs', region: 'auto' }
  for (const [field, value] of Object.entries(fields))
    writeStoragePreference('s3-compatible', field, value)
  for (const field of ['access-key-id', 'secret-access-key'])
    await appCredentialServices.manager.set(credentialRef('s3-compatible', field, 'default'), 'key')
  // This device keeps the copies it downloads, so each test's document is its own.
  DOCUMENT_ID = `cancelled-open-${++uploads}`
  entry = {
    id: `storage:s3-compatible:${DOCUMENT_ID}`,
    kind: 'storage',
    providerId: 's3-compatible',
    documentId: DOCUMENT_ID,
    name: 'Cancelled design',
    updatedAt: '2026-01-02T03:04:05.000Z'
  }
  recentBefore = recentDocuments.value
  recentDocuments.value = [entry]
  createHomeTab()
})

afterEach(async () => {
  restore()
  recentDocuments.value = recentBefore
  for (const tab of getTabsSnapshot()) await closeTab(tab.id, 'discard')
  clearToasts()
})

const recentIds = () => recentDocuments.value.map(({ id }) => id)
const openingFailed = () => toast.toasts.value.filter((item) => item.variant === 'error')

describe('opening a stored document from Recents', () => {
  test('can be retried after a temporary storage failure, and opens its tab', async () => {
    bucket.addDocument(DOCUMENT_ID, new Uint8Array([1]), 'Cancelled design')
    let available = false
    bucket.intercept = ({ key, range }) =>
      !available && key === documentFigKey(DOCUMENT_ID) && !range
        ? new Response(
            '<Error><Code>ServiceUnavailable</Code><Message>Temporary storage interruption</Message></Error>',
            { status: 503, headers: { 'content-type': 'application/xml' } }
          )
        : undefined

    await expect(openRecentDocument(entry)).rejects.toThrow('Temporary storage interruption')
    expect(recentIds()).toEqual([entry.id])

    available = true
    await settle(openRecentDocument(entry))
    expect(getActiveStore().state.documentName).toBe('Cancelled design')
    expect(getActiveStore().getStorageBinding()?.documentId).toBe(DOCUMENT_ID)
  })

  test('stays in Recents when the network drops while it opens', async () => {
    bucket.addDocument(DOCUMENT_ID, new Uint8Array([1]), 'Cancelled design')
    bucket.intercept = ({ key }) => {
      if (key === documentFigKey(DOCUMENT_ID)) throw new TypeError('network connection was lost')
    }

    await expect(openRecentDocument(entry)).rejects.toThrow()
    expect(recentIds()).toEqual([entry.id])
  })

  test('is forgotten when storage says its document is missing', async () => {
    await expect(openRecentDocument(entry)).rejects.toThrow(StorageDocumentNotFoundError)
    await expect(openRecentDocument(entry)).rejects.toThrow('Document not found')
    expect(recentIds()).toEqual([])
  })

  test('stays in Recents, with no failure shown, when its loading tab is closed', async () => {
    bucket.addDocument(DOCUMENT_ID, new Uint8Array([1]), 'Cancelled design')
    const started = createDeferred<undefined>()
    const gate = createDeferred<undefined>()
    bucket.intercept = async ({ key, range }) => {
      if (key !== documentFigKey(DOCUMENT_ID) || range) return undefined
      started.resolve(undefined)
      await gate.promise
      return new Response(new Uint8Array([1]))
    }

    const opening = openRecentDocument(entry).catch((error: unknown) => error)
    await started.promise
    const loading = getTabsSnapshot().at(-1)
    expect(loading?.store.state.documentName).toBe('Cancelled design')
    const tabs = getTabsSnapshot().length
    await closeTab(loading?.id ?? '', 'discard')
    expect(getTabsSnapshot()).toHaveLength(tabs - 1)
    gate.resolve(undefined)
    await opening
    await settle(opening)

    expect(recentIds()).toEqual([entry.id])
    expect(openingFailed()).toEqual([])
  })
})
