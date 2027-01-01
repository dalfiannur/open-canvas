import { afterEach, expect, test } from 'bun:test'

import {
  activeStorageProviderID,
  readStoragePreferences,
  writeStoragePreference
} from '@/app/integrations/storage'

afterEach(() => {
  activeStorageProviderID.value = 's3-compatible'
  writeStoragePreference('s3-compatible', 'bucket', '')
})

test('a provider an older version saved that this build lacks reads as the bucket, set up as it was', () => {
  writeStoragePreference('s3-compatible', 'bucket', 'designs')
  activeStorageProviderID.value = 'openpencil-cloud'
  expect(activeStorageProviderID.value).toBe('s3-compatible')
  expect(readStoragePreferences(activeStorageProviderID.value).bucket).toBe('designs')
})
