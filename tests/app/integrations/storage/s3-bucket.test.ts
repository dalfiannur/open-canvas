import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { createS3StorageAdapter, StorageDocumentNotFoundError } from '@/app/integrations/storage'
import type { StorageAdapter } from '@/app/integrations/storage'
import { documentFigKey, documentMetaKey } from '@/app/integrations/storage/namespace'

import { installMemoryBucket, type MemoryBucket } from '#tests/helpers/storage/bucket'
import { figWithThumbnail, THUMBNAIL_PNG } from '#tests/helpers/storage/fig'

let bucket: MemoryBucket
let restore: () => void
let adapter: StorageAdapter

beforeEach(() => {
  ;({ bucket, restore } = installMemoryBucket())
  adapter = createS3StorageAdapter({
    preferences: { endpoint: 'https://s3.example.com', bucket: 'designs', region: 'auto' },
    resolveCredential: async (field) => (field === 'access-key-id' ? 'access-key' : 'secret-key'),
    profileId: 'default'
  })
})
afterEach(() => restore())

describe('an S3 bucket as storage', () => {
  test('lists previews through ranges, never reading a document whole', async () => {
    const fig = await figWithThumbnail()
    bucket.addDocument('remote-1', fig, 'Remote design')

    expect(await adapter.listDocuments()).toEqual([
      expect.objectContaining({ id: 'remote-1', name: 'Remote design' })
    ])
    expect(await adapter.getThumbnail?.('remote-1')).toEqual(THUMBNAIL_PNG)

    const key = documentFigKey('remote-1')
    expect(bucket.count('GET', key, true)).toBeGreaterThan(0)
    expect(bucket.count('GET', key, false)).toBe(0)
  })

  test('reads a document whole when it is opened', async () => {
    const fig = await figWithThumbnail()
    bucket.addDocument('remote-1', fig, 'Remote design')

    expect((await adapter.getDocument('remote-1')).bytes).toEqual(fig)
    expect(bucket.count('GET', documentFigKey('remote-1'), false)).toBe(1)
  })

  test('says a document is missing when the bucket has none, and reports a temporary outage as it is', async () => {
    await expect(adapter.getDocument('absent')).rejects.toBeInstanceOf(StorageDocumentNotFoundError)

    bucket.addDocument('busy', new Uint8Array([1]), 'Busy')
    bucket.intercept = ({ key, range }) =>
      key === documentFigKey('busy') && !range
        ? new Response(
            '<Error><Code>ServiceUnavailable</Code><Message>Temporary storage interruption</Message></Error>',
            { status: 503, headers: { 'content-type': 'application/xml' } }
          )
        : undefined
    const failure = await adapter.getDocument('busy').catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(Error)
    expect(failure).not.toBeInstanceOf(StorageDocumentNotFoundError)
    expect((failure as Error).message).toContain('Temporary storage interruption')
  })

  test('stores a document with its name, and deleting it removes both objects', async () => {
    const fig = await figWithThumbnail()
    await adapter.putDocument('poster', fig, {
      name: 'Poster',
      updatedAt: '2026-02-03T04:05:06.000Z'
    })

    // An exported .fig is a zip archive.
    expect(bucket.objects.get(documentFigKey('poster'))?.subarray(0, 4)).toEqual(
      new Uint8Array([0x50, 0x4b, 0x03, 0x04])
    )
    expect(await adapter.listDocuments()).toEqual([
      expect.objectContaining({ id: 'poster', name: 'Poster' })
    ])

    await adapter.deleteDocument('poster')
    expect(bucket.objects.has(documentFigKey('poster'))).toBe(false)
    expect(bucket.objects.has(documentMetaKey('poster'))).toBe(false)
    expect(await adapter.listDocuments()).toEqual([])
  })
})
