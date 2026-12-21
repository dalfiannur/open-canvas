import { afterEach, beforeEach, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'
import { createStorageAdapter, writeStoragePreference } from '@/app/integrations/storage'
import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'
import { createMemoryLocalCanvasStore } from '@/app/storage/local-store'
import { resetLocalCanvasStoreForTests } from '@/app/storage/local-store/store'
import { writeDocumentTo } from '@/app/storage/save-to/write'
import { createMemoryOutbox, followUpload, resetOutboxForTests } from '@/app/storage/sync'

import { installMemoryBucket, type MemoryBucket } from '#tests/helpers/storage/bucket'

let bucket: MemoryBucket
let restore: () => void

beforeEach(async () => {
  ;({ bucket, restore } = installMemoryBucket())
  resetLocalCanvasStoreForTests(createMemoryLocalCanvasStore())
  resetOutboxForTests(createMemoryOutbox())
  const fields = { endpoint: 'https://s3.example.com', bucket: 'designs', region: 'auto' }
  for (const [field, value] of Object.entries(fields))
    writeStoragePreference('s3-compatible', field, value)
  for (const field of ['access-key-id', 'secret-access-key'])
    await appCredentialServices.manager.set(credentialRef('s3-compatible', field, 'default'), 'key')
})

afterEach(() => {
  restore()
  resetLocalCanvasStoreForTests()
  resetOutboxForTests()
})

test('Save to uploads the open document to the bucket and lists it under its new name', async () => {
  const store = createEditorStore()
  const binding = await writeDocumentTo(store, { providerId: 's3-compatible' }, 'Poster')
  expect(binding).not.toBeNull()
  if (!binding) return

  expect(await followUpload(binding.documentId)).toBe('uploaded')

  const stored = [...bucket.objects].filter(([key]) => key.includes('/canvases/'))
  expect(stored.map(([key]) => key).toSorted()).toEqual([
    expect.stringMatching(/^open_pencil_storage\/canvases\/[^/]+\.fig$/),
    expect.stringMatching(/^open_pencil_storage\/canvases\/[^/]+\.meta\.json$/)
  ])
  const uploaded = stored.find(([key]) => key.endsWith('.fig'))?.[1]
  // An exported .fig is a zip archive holding the document and its thumbnail.
  expect(uploaded?.subarray(0, 4)).toEqual(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))
  expect(await createStorageAdapter({ providerId: 's3-compatible' }).listDocuments()).toEqual([
    expect.objectContaining({ id: binding.documentId, name: 'Poster' })
  ])
})
