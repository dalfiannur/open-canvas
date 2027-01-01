import {
  activeStorageProviderID,
  createStorageAdapter,
  isStorageConfigured,
  sameStorageLocation,
  storageLocationOf,
  storageProviderAvailable
} from '@/app/integrations/storage'
import type { StorageDocument, StorageLocation } from '@/app/integrations/storage'
import {
  getLocalCanvasStore,
  type LocalCanvasMeta,
  type LocalCanvasStore
} from '@/app/storage/local-store'
import { reconcileStorageDocuments } from '@/app/storage/reconcile'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'

export type StorageWorkspaceSnapshot = {
  documents: StorageDocument[]
  configured: boolean
}

/**
 * Removes this device's copies that reconciliation found deleted, each only if it is as it was when
 * read: listing the provider takes a while, and an edit saved meanwhile makes it unsent work again.
 */
export async function purgeUnchangedCopies(
  store: LocalCanvasStore,
  read: LocalCanvasMeta[],
  ids: string[]
): Promise<void> {
  const before = new Map(read.map((metadata) => [metadata.id, metadata]))
  for (const id of ids) {
    const unchangedFrom = before.get(id)
    if (unchangedFrom) await store.remove(id, { unchangedFrom })
  }
}

function localDocument(metadata: LocalCanvasMeta): StorageDocument {
  return {
    id: metadata.id,
    name: metadata.name,
    updatedAt: metadata.updatedAt,
    metadataAuthoritative: true
  }
}

/**
 * Documents an older version kept here for a provider this build does not have, unsent ones
 * included: no other place lists them, so storage does, each with the location it is kept under.
 */
function documentsOnlyHere(metas: LocalCanvasMeta[]): StorageDocument[] {
  return metas
    .filter(
      (metadata) => metadata.hasFig && !metadata.tombstoned && !storageProviderAvailable(metadata)
    )
    .map((metadata) => ({ ...localDocument(metadata), location: storageLocationOf(metadata) }))
}

/** The configured storage bucket, the location home lists when no other is chosen. */
export function activeStorageLocation(): StorageLocation {
  return { providerId: activeStorageProviderID.value }
}

/**
 * Lists one storage location for home: the provider's documents merged with this device's
 * copies, so unsent work shows while the provider is unreachable or not configured, and after
 * them the documents only this device has.
 */
export function createStorageWorkspaceSource(
  onSnapshot: (snapshot: StorageWorkspaceSnapshot) => void,
  location: () => StorageLocation = activeStorageLocation
) {
  const isCurrent = (requested: StorageLocation) => sameStorageLocation(requested, location())
  const isHere = (metadata: StorageLocation, requested: StorageLocation) =>
    sameStorageLocation(storageLocationOf(metadata), requested)

  return {
    subscribe(listener: () => void): () => void {
      return onStorageWorkspaceEvent((event) => {
        if (isCurrent(event) || !storageProviderAvailable(event)) listener()
      })
    },

    async refresh(): Promise<StorageDocument[] | null> {
      const requested = location()
      const configured = await isStorageConfigured(requested.providerId)
      const localStore = getLocalCanvasStore()
      const metas = await localStore.listMetas(true)
      const local = metas.filter((metadata) => isHere(metadata, requested))
      const onlyHere = documentsOnlyHere(metas)
      const localDocuments = [
        ...local.filter((metadata) => !metadata.tombstoned).map(localDocument),
        ...onlyHere
      ]
      if (!configured) {
        if (!isCurrent(requested)) return null
        onSnapshot({ documents: localDocuments, configured })
        return localDocuments
      }

      let remote: StorageDocument[]
      try {
        remote = await createStorageAdapter(requested).listDocuments()
      } catch (error) {
        // Out of reach or signed out: this device's copies still show, beside the error.
        if (isCurrent(requested)) onSnapshot({ documents: localDocuments, configured })
        throw error
      }
      const reconciliation = reconcileStorageDocuments(local, remote)
      await purgeUnchangedCopies(localStore, local, reconciliation.localIdsToPurge)
      for (const document of reconciliation.remoteDocumentsToSeed) {
        await localStore.upsertIndexMeta({
          id: document.id,
          ...storageLocationOf(requested),
          name: document.name,
          updatedAt: document.updatedAt,
          syncStatus: 'synced',
          lastSyncedAt: document.updatedAt,
          lastSyncError: null
        })
      }
      if (!isCurrent(requested)) return null
      const documents = [...reconciliation.documents, ...onlyHere]
      onSnapshot({ documents, configured })
      return documents
    },

    async loadPreview(id: string): Promise<Uint8Array | null> {
      const requested = location()
      const localStore = getLocalCanvasStore()
      const local = await localStore.readThumb(id)
      if (local?.byteLength) return local
      const adapter = createStorageAdapter(requested)
      if (!adapter.getThumbnail) return null
      const remote = await adapter.getThumbnail(id)
      if (!remote?.byteLength) return null
      if (isCurrent(requested)) await localStore.writeThumb(id, remote)
      return remote
    }
  }
}
