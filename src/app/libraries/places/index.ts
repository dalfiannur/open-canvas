import type { LibraryCatalog, LibrarySummary } from '@open-pencil/core/library'
import type { LibraryLocation } from '@open-pencil/scene-graph'

import type { EditorStore } from '@/app/editor/session'

import { bucketLibraries, bucketLibraryCatalog, documentBucket, inBucket } from './bucket'
import { knownLibraryFilesFor, libraryFileCatalog, usesLibraryFiles } from './files'

/** A library and where a document finds it. */
export interface LocatedLibrary {
  summary: LibrarySummary
  location: LibraryLocation
}

/**
 * Where a document finds libraries: in its own bucket, or in files. A document reaches only
 * libraries kept the way it is kept, so a library it uses is found the same on every machine.
 */
export class LibraryPlaces {
  /**
   * The catalog `libraryId`, at `location`, is read from for `editor`'s document; null where the
   * document can't reach that place, such as one an older version of the app knew.
   */
  catalogFor(
    editor: EditorStore,
    location: LibraryLocation,
    libraryId: string
  ): LibraryCatalog | null {
    if (location.kind === 'bucket') {
      const bucket = documentBucket(editor)
      return bucket && inBucket(bucket, location) ? bucketLibraryCatalog(bucket, location) : null
    }
    if (location.kind !== 'file' || !usesLibraryFiles(editor)) return null
    return libraryFileCatalog(editor, location, libraryId)
  }

  /**
   * The libraries `editor`'s document can turn on: its bucket's, or the library files this machine
   * knows. A place that can't be read now lists none; a library listed by two places keeps the
   * first.
   */
  async discover(editor: EditorStore): Promise<LocatedLibrary[]> {
    const bucket = documentBucket(editor)
    const found = await Promise.all([
      listed('bucket', async () => (bucket ? bucketLibraries(bucket) : [])),
      listed('files', async () => (usesLibraryFiles(editor) ? knownLibraryFilesFor(editor) : []))
    ])
    const seen = new Set<string>()
    return found.flat().filter(({ summary }) => {
      if (seen.has(summary.libraryId)) return false
      seen.add(summary.libraryId)
      return true
    })
  }
}

async function listed(
  place: string,
  list: () => Promise<LocatedLibrary[]>
): Promise<LocatedLibrary[]> {
  try {
    return await list()
  } catch (error) {
    console.warn(`[Libraries] ${place} libraries unavailable`, error)
    return []
  }
}
