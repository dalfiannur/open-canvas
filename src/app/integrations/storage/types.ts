import type { DocumentKind } from '@open-pencil/scene-graph'

import type { CredentialResolver } from '@/app/settings/credentials/types'

export type StorageProviderID = string
export type StorageFieldID = string

/**
 * Where documents live: a provider and the profile used with it. A location an older version
 * saved may name a provider this build does not have (`storageProviderAvailable`).
 */
export type StorageLocation = {
  providerId: StorageProviderID
  /** Defaults to `default`, the one profile of single-account providers. */
  profileId?: string
}

export type StorageDocumentBinding = StorageLocation & {
  documentId: string
}

/** How much of a transfer is done; `totalBytes` is null where the provider does not say. */
export type StorageTransferProgress = { transferredBytes: number; totalBytes: number | null }

export type StorageDocumentMetadata = {
  name: string
  updatedAt: string
}

export type StorageDocument = StorageDocumentMetadata & {
  id: string
  /** A design or a board, when the provider lists it; providers that cannot say leave it out. */
  kind?: DocumentKind
  thumbnailURL?: string | null
  metadataAuthoritative?: boolean
  /**
   * Where this device's copy lives when that is not the location listed: a provider this build
   * does not have, whose documents are only here.
   */
  location?: StorageLocation
}

export type StorageUsage = {
  bytesUsed: number
  objectCount: number
  documentCount: number
}

export type StorageConnectionResult = {
  ok: boolean
  message: string
}

export interface LibraryObjectSummary {
  key: string
  size: number | null
  etag: string | null
}

export interface LibraryObjectValue {
  bytes: Uint8Array | null
  etag: string | null
}

export interface LibraryObjectWriteOptions {
  ifMatch?: string
  ifNoneMatch?: '*'
}

export interface LibraryObjectStore {
  getObject(key: string): Promise<Uint8Array | null>
  getObjectValue?(key: string): Promise<LibraryObjectValue>
  putObject(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    options?: LibraryObjectWriteOptions
  ): Promise<void>
  listObjects(prefix: string): Promise<LibraryObjectSummary[]>
}

export interface StorageAdapter {
  testConnection(): Promise<StorageConnectionResult>
  listDocuments(): Promise<StorageDocument[]>
  getDocument(
    id: string,
    onProgress?: (progress: StorageTransferProgress) => void,
    signal?: AbortSignal
  ): Promise<Uint8Array>
  putDocument(
    id: string,
    bytes: Uint8Array,
    metadata: StorageDocumentMetadata,
    onProgress?: (progress: StorageTransferProgress) => void
  ): Promise<void>
  deleteDocument(id: string): Promise<void>
  /** The document's name and time; null for a document that is not there. */
  getDocumentMetadata?(id: string): Promise<StorageDocumentMetadata | null>
  /**
   * A mark of the document's stored bytes that changes whenever they do, read without them; null
   * when the document is not there.
   */
  getDocumentRevision?(id: string): Promise<string | null>
  /**
   * The document's stored bytes with the mark `getDocumentRevision` reports for them, from one
   * read; null bytes when the document is not there.
   */
  getDocumentObject?(id: string): Promise<LibraryObjectValue>
  getUsage(): Promise<StorageUsage>
  getThumbnail?(id: string): Promise<Uint8Array | null>
  libraryObjects?: LibraryObjectStore
}

export type StoragePreferenceField = {
  id: StorageFieldID
  label: string
  kind: 'text' | 'url'
  required?: boolean
  placeholder?: string
}

export type StorageCredentialField = {
  id: StorageFieldID
  label: string
  required?: boolean
  placeholder?: string
}

export type StorageProviderRuntime = {
  preferences: Readonly<Record<StorageFieldID, string>>
  resolveCredential(field: StorageFieldID): Promise<string | null>
  profileId: string
}

export type StorageProviderRegistration = {
  id: StorageProviderID
  label: string
  description: string
  preferenceFields: readonly StoragePreferenceField[]
  credentialFields: readonly StorageCredentialField[]
  createAdapter(runtime: StorageProviderRuntime): StorageAdapter
}

export type StorageAdapterContext = {
  preferences: Readonly<Record<StorageFieldID, string>>
  credentials: CredentialResolver
  profileId?: string
}
