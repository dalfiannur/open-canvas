import {
  activeStorageProviderID,
  isStorageConfigured,
  readStoragePreferences
} from '@/app/integrations/storage'

import type { SaveDestination } from './model'

/** Where this device can save a document to now; null until storage is set up. */
export async function saveDestination(): Promise<SaveDestination | null> {
  const providerId = activeStorageProviderID.value
  if (!(await isStorageConfigured(providerId))) return null
  const bucket = readStoragePreferences(providerId).bucket.trim()
  return { location: { providerId }, label: bucket || providerId }
}
