import type { StorageLocation } from '@/app/integrations/storage'

/** The place Save to puts a document: the storage bucket, once it is set up. */
export type SaveDestination = {
  location: StorageLocation
  /** What the person knows it by, such as the bucket's name. */
  label: string
}

/** Why a save did not reach its destination. */
export type SaveFailure = 'offline' | 'unavailable'

export type SaveToState =
  | { kind: 'ready' }
  | { kind: 'saving'; sentBytes: number; totalBytes: number }
  | { kind: 'error'; reason: SaveFailure }
