import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

import { S3_STORAGE_PROVIDER, storageProviderRegistry } from './providers'
import type { StorageFieldID, StorageProviderID } from './types'

export type StoragePreferences = Record<StorageProviderID, Record<StorageFieldID, string>>

const storedProviderID = useLocalStorage<StorageProviderID>(
  'open-pencil:storage:provider',
  S3_STORAGE_PROVIDER.id
)

/** The provider storage uses; one an older version saved that this build lacks reads as the bucket. */
export const activeStorageProviderID = computed<StorageProviderID>({
  get: () =>
    storageProviderRegistry.has(storedProviderID.value)
      ? storedProviderID.value
      : S3_STORAGE_PROVIDER.id,
  set: (id) => {
    storedProviderID.value = id
  }
})

const storedPreferences = useLocalStorage<StoragePreferences>('open-pencil:storage:preferences', {})

export function readStoragePreferences(
  providerID: StorageProviderID
): Readonly<Record<StorageFieldID, string>> {
  return { ...storedPreferences.value[providerID] }
}

export function writeStoragePreference(
  providerID: StorageProviderID,
  field: StorageFieldID,
  value: string
): void {
  const provider = storageProviderRegistry.get(providerID)
  if (!provider.preferenceFields.some((definition) => definition.id === field)) {
    throw new Error(`Unknown preference field for ${providerID}: ${field}`)
  }
  storedPreferences.value = {
    ...storedPreferences.value,
    [providerID]: {
      ...storedPreferences.value[providerID],
      [field]: value.trim()
    }
  }
}

export function storagePreferencesComplete(providerID: StorageProviderID): boolean {
  const provider = storageProviderRegistry.get(providerID)
  const preferences = readStoragePreferences(providerID)
  return provider.preferenceFields.every(
    (field) => !field.required || Boolean(preferences[field.id]?.trim())
  )
}
