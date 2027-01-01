import { afterEach, describe, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'
import { isEqual, uniqBy } from 'es-toolkit'

import {
  bindLibraryRevision,
  LibraryRevisionIntegrityError,
  MemoryLibraryCatalog,
  type LibraryCatalog
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { DocumentLibraryCatalog } from '@/app/libraries/catalog/document'
import {
  LibraryAccessError,
  LibraryFileMissingError
} from '@/app/libraries/catalog/library-document'
import { LibraryPlaces } from '@/app/libraries/places'
import * as tauriEnv from '@/app/tauri/env'

import { closeLibraryCaches, isolatedLibraryCache } from '#tests/helpers/libraries/cache'

const editors: EditorStore[] = []

/** `editor`, disposed after the test, though its assertions fail. */
function keep(editor: EditorStore): EditorStore {
  editors.push(editor)
  return editor
}

afterEach(async () => {
  for (const editor of editors.splice(0)) editor.dispose()
  vi.restoreAllMocks()
  await closeLibraryCaches()
})

/** Two documents of a bucket that publish libraries. */
const OWN = {
  kind: 'bucket',
  endpoint: 'https://s3.example.com',
  bucket: 'team',
  documentId: 'own-library'
} as const
const OTHER = { ...OWN, documentId: 'other-library' } as const

function kit(width = 80) {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button',
    width
  })
  return graph
}

/** Places that find `own`'s libraries at `OWN`, then `other`'s at `OTHER`. */
function placesWith(own: LibraryCatalog, other?: LibraryCatalog) {
  const held = [
    { catalog: own, location: OWN },
    ...(other ? [{ catalog: other, location: OTHER }] : [])
  ]
  const places = new LibraryPlaces()
  vi.spyOn(places, 'discover').mockImplementation(async () => {
    const found = await Promise.all(
      held.map(async ({ catalog, location }) => {
        const summaries = await catalog.listLibraries().catch(() => [])
        return summaries.map((summary) => ({ summary, location }))
      })
    )
    return uniqBy(found.flat(), ({ summary }) => summary.libraryId)
  })
  vi.spyOn(places, 'catalogFor').mockImplementation(
    (_editor, location) => held.find((place) => isEqual(place.location, location))?.catalog ?? null
  )
  return places
}

describe('a document’s libraries', () => {
  test('are read where the document keeps each, though another place lists the same ID', async () => {
    const library = new MemoryLibraryCatalog()
    const other = new MemoryLibraryCatalog()
    await library.publishRevision({ libraryId: 'kit', name: 'Own kit', graph: kit() })
    const theirs = await other.publishRevision({
      libraryId: 'kit',
      name: 'Other kit',
      graph: kit()
    })
    const editor = keep(createEditorStore())
    bindLibraryRevision(editor.graph, theirs, OTHER)
    const catalog = new DocumentLibraryCatalog(
      editor,
      placesWith(library, other),
      isolatedLibraryCache()
    )

    expect((await catalog.listLibraries()).map((library) => library.name)).toEqual(['Other kit'])
    expect(catalog.locationOf('kit')).toEqual(OTHER)
    expect((await catalog.getRevision('kit')).manifest.name).toBe('Other kit')
  })

  test('never read a kept version over one their library refuses as corrupt', async () => {
    const library = new MemoryLibraryCatalog()
    const revision = await library.publishRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph: kit()
    })
    const editor = keep(createEditorStore())
    bindLibraryRevision(editor.graph, revision, OWN)
    const cache = isolatedLibraryCache()
    await cache.cacheRevision(revision, OWN)
    const corrupt: LibraryCatalog = {
      listLibraries: () => library.listLibraries(),
      getRevision: () => Promise.reject(new LibraryRevisionIntegrityError('Checksum mismatch')),
      publishRevision: (input) => library.publishRevision(input)
    }
    const catalog = new DocumentLibraryCatalog(editor, placesWith(corrupt), cache)

    await expect(catalog.getRevision('kit', revision.manifest.revisionId)).rejects.toBeInstanceOf(
      LibraryRevisionIntegrityError
    )
  })

  test('say why each one they use can’t be read', async () => {
    const library = new MemoryLibraryCatalog()
    const locked = await library.publishRevision({ libraryId: 'kit', name: 'Kit', graph: kit() })
    const brand = await library.publishRevision({
      libraryId: 'brand',
      name: 'Brand',
      graph: kit()
    })
    const editor = keep(createEditorStore())
    // A file the app may not read yet, and a bucket a document not kept in one can't reach.
    bindLibraryRevision(editor.graph, locked, OWN)
    bindLibraryRevision(editor.graph, brand, {
      kind: 'bucket',
      endpoint: 'https://s3.example.com',
      bucket: 'team',
      documentId: 'doc'
    })
    const unreadable: LibraryCatalog = {
      listLibraries: () => Promise.reject(new LibraryAccessError()),
      getRevision: () => Promise.reject(new LibraryAccessError()),
      publishRevision: (input) => library.publishRevision(input)
    }
    const catalog = new DocumentLibraryCatalog(
      editor,
      placesWith(unreadable),
      isolatedLibraryCache()
    )

    const listed = await catalog.listLibraries()
    expect([...catalog.unreachable]).toEqual([
      ['kit', 'access'],
      ['brand', 'elsewhere']
    ])
    // Each is still listed as the document remembers it.
    expect(listed.map((library) => library.name)).toEqual(['Kit', 'Brand'])
  })

  test('find a library file missing though this computer remembers it there', async () => {
    const library = new MemoryLibraryCatalog()
    const revision = await library.publishRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph: kit()
    })
    const editor = keep(createEditorStore())
    const location = { kind: 'file', path: '../design-system/kit.fig' } as const
    bindLibraryRevision(editor.graph, revision, location)
    // The remembered file is listed where the document says, but it has moved since.
    const summary = (await library.listLibraries())[0]
    class RememberedFile extends LibraryPlaces {
      override discover() {
        return Promise.resolve([{ summary, location }])
      }
      override catalogFor(): LibraryCatalog {
        return {
          listLibraries: () => Promise.reject(new LibraryFileMissingError()),
          getRevision: () => Promise.reject(new LibraryFileMissingError()),
          publishRevision: (input) => library.publishRevision(input)
        }
      }
    }
    const places = new RememberedFile()
    const catalog = new DocumentLibraryCatalog(editor, places, isolatedLibraryCache())

    await catalog.listLibraries()
    expect([...catalog.unreachable]).toEqual([['kit', 'missing']])
  })

  test('find a bucket document gone though the bucket still notes its library', async () => {
    const library = new MemoryLibraryCatalog()
    const revision = await library.publishRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph: kit()
    })
    const editor = keep(createEditorStore())
    const location = {
      kind: 'bucket',
      endpoint: 'https://s3.example.com',
      bucket: 'team',
      documentId: 'deleted'
    } as const
    bindLibraryRevision(editor.graph, revision, location)
    const summary = (await library.listLibraries())[0]
    class NotedBucket extends LibraryPlaces {
      override discover() {
        return Promise.resolve([{ summary, location }])
      }
      override catalogFor(): LibraryCatalog {
        const gone = () => Promise.reject(new Error('Document not found'))
        return { listLibraries: gone, getRevision: gone, publishRevision: gone }
      }
    }
    const catalog = new DocumentLibraryCatalog(editor, new NotedBucket(), isolatedLibraryCache())

    await catalog.listLibraries()
    expect([...catalog.unreachable]).toEqual([['kit', 'unavailable']])
  })

  test('never take the newest version of another folder’s file of the same name', async () => {
    const library = new MemoryLibraryCatalog()
    // This folder's kit.fig is at a version this computer never read; the other's is newer.
    const ours = await library.publishRevision({ libraryId: 'kit', name: 'Kit', graph: kit() })
    const theirs = await library.publishRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph: kit(120),
      previousRevisionId: ours.manifest.revisionId
    })
    const location = { kind: 'file', path: 'kit.fig' } as const
    const documentAt = (path: string, uses: typeof theirs) => {
      const editor = keep(createEditorStore())
      editor.getDocumentFilePath = () => path
      bindLibraryRevision(editor.graph, uses, location)
      return editor
    }
    const ourDocument = documentAt('/a/doc.fig', ours)
    const other = documentAt('/b/doc.fig', theirs)
    // The other folder's kit.fig can be read; this one's can't.
    class TwoFolders extends LibraryPlaces {
      override catalogFor(editor: EditorStore): LibraryCatalog {
        const gone = () => Promise.reject(new LibraryFileMissingError())
        return editor === other
          ? library
          : { listLibraries: gone, getRevision: gone, publishRevision: gone }
      }
    }
    const places = new TwoFolders()
    const cache = isolatedLibraryCache()
    const desktop = vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
    try {
      await new DocumentLibraryCatalog(other, places, cache).getRevision('kit')

      await expect(
        new DocumentLibraryCatalog(ourDocument, places, cache).getRevision('kit')
      ).rejects.toThrow('Library revision not found')
    } finally {
      desktop.mockRestore()
    }
  })

  test('turn on again offline at the version they use, read before only by its ID', async () => {
    const library = new MemoryLibraryCatalog()
    const revision = await library.publishRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph: kit()
    })
    const editor = keep(createEditorStore())
    bindLibraryRevision(editor.graph, revision, OWN)
    const cache = isolatedLibraryCache()
    let online = true
    const reachable: LibraryCatalog = {
      listLibraries: () => library.listLibraries(),
      getRevision: (libraryId, revisionId) =>
        online ? library.getRevision(libraryId, revisionId) : Promise.reject(new Error('offline')),
      publishRevision: (input) => library.publishRevision(input)
    }
    const catalog = new DocumentLibraryCatalog(editor, placesWith(reachable), cache)
    // Inserting reads the version the document uses by its ID.
    await catalog.getRevision('kit', revision.manifest.revisionId)

    online = false
    expect((await catalog.getRevision('kit')).manifest.revisionId).toBe(
      revision.manifest.revisionId
    )
  })

  test('name a library file found for them from where the document is now', async () => {
    const library = new MemoryLibraryCatalog()
    await library.publishRevision({ libraryId: 'kit', name: 'Kit', graph: kit() })
    const summary = expectDefined((await library.listLibraries())[0])
    const editor = keep(createEditorStore())
    let documentPath = '/a/doc.fig'
    editor.getDocumentFilePath = () => documentPath
    // This computer knows /a/kit.fig, which the document in /a names kit.fig.
    class KnownFile extends LibraryPlaces {
      override discover() {
        return Promise.resolve([{ summary, location: { kind: 'file', path: 'kit.fig' } as const }])
      }
    }
    vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
    const catalog = new DocumentLibraryCatalog(editor, new KnownFile(), isolatedLibraryCache())
    await catalog.listLibraries()

    // Saved to another folder before the library is turned on.
    documentPath = '/b/doc.fig'
    expect(catalog.locationOf('kit')).toEqual({ kind: 'file', path: '../a/kit.fig' })
  })

  test('turn on a version read though it can’t be kept on this computer', async () => {
    const library = new MemoryLibraryCatalog()
    await library.publishRevision({ libraryId: 'kit', name: 'Kit', graph: kit() })
    const editor = keep(createEditorStore())
    const cache = isolatedLibraryCache()
    cache.cacheRevision = () => Promise.reject(new Error('QuotaExceededError'))
    const catalog = new DocumentLibraryCatalog(editor, placesWith(library), cache)

    await catalog.listLibraries()
    expect((await catalog.getRevision('kit')).manifest.name).toBe('Kit')
  })

  test('never take another place’s newest version of the same ID for the one they use', async () => {
    const library = new MemoryLibraryCatalog()
    const other = new MemoryLibraryCatalog()
    await library.publishRevision({ libraryId: 'kit', name: 'Own kit', graph: kit() })
    const theirs = await other.publishRevision({
      libraryId: 'kit',
      name: 'Other kit',
      graph: kit()
    })
    const cache = isolatedLibraryCache()
    await cache.cacheRevision(theirs, OTHER)
    const offline: LibraryCatalog = {
      listLibraries: () => Promise.reject(new Error('offline')),
      getRevision: () => Promise.reject(new Error('offline')),
      publishRevision: (input) => library.publishRevision(input)
    }
    const editor = keep(createEditorStore())
    editor.graph.enabledLibraries.set('kit', {
      libraryId: 'kit',
      revisionId: 'unread',
      enabled: false,
      location: OWN
    })
    const catalog = new DocumentLibraryCatalog(editor, placesWith(offline, other), cache)

    await expect(catalog.getRevision('kit')).rejects.toThrow('Library revision not found')
  })
})
