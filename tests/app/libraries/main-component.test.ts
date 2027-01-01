import { afterEach, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'

import {
  bindLibraryRevision,
  createLibraryRevision,
  materializeLibraryAsset
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { setActiveEditorStore, useActiveEditorStoreRef } from '@/app/editor/active-store'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import type { StorageAdapter } from '@/app/integrations/storage/types'
import {
  openLibraryMainComponent,
  watchLibraryMainComponents
} from '@/app/libraries/main-component'
import * as bucketPlaces from '@/app/libraries/places/bucket'
import { toast } from '@/app/shell/ui'
import * as storageTabs from '@/app/tabs/open/storage'

import { settle } from '#tests/helpers/async'
import { bucketDocument, MemoryObjects } from '#tests/helpers/libraries/objects'

const SCREENS = { providerId: 's3-compatible', profileId: 'team', documentId: 'screens' }

const editors: EditorStore[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
  vi.restoreAllMocks()
})

/** A document of a bucket using a library another document there publishes. */
async function bucketInstance() {
  const library = new SceneGraph()
  library.createNode('COMPONENT', library.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button'
  })
  const revision = await createLibraryRevision({ libraryId: 'kit', name: 'Kit', graph: library })
  const editor = createEditorStore()
  editors.push(editor)
  editor.setStorageDocumentSource(SCREENS, 'Screens')
  const { componentId } = materializeLibraryAsset(editor.graph, revision, 'button')
  const getDocumentMetadata = vi.fn(async () => ({ name: 'Kit', updatedAt: '' }))
  const bucket = {
    ...bucketDocument(new MemoryObjects(), 'screens'),
    adapter: asDouble<StorageAdapter>({ getDocumentMetadata })
  }
  vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
  const { endpoint, bucket: name } = bucket
  bindLibraryRevision(editor.graph, revision, {
    kind: 'bucket',
    endpoint,
    bucket: name,
    documentId: 'kit-document'
  })
  return { editor, componentId, library, getDocumentMetadata }
}

test('says why it can’t open a library’s document, not a click that does nothing', async () => {
  const { editor, componentId } = await bucketInstance()
  const instance = editor.graph.createInstance(componentId, editor.graph.getPages()[0].id)
  if (!instance) throw new Error('Expected the instance')
  vi.spyOn(storageTabs, 'openStorageDocumentInNewTab').mockRejectedValue(
    new Error('The bucket refused the request')
  )
  const said = createDeferred<string>()
  vi.spyOn(toast, 'error').mockImplementation((message) => {
    said.resolve(message)
    return 1
  })
  const active = useActiveEditorStoreRef()
  const before = active.value
  setActiveEditorStore(editor)
  const stop = watchLibraryMainComponents()
  try {
    editor.select([instance.id])
    await editor.goToMainComponent()
    expect(await said.promise).toContain('The bucket refused the request')
  } finally {
    stop()
    active.value = before
  }
})

test('goes to a bucket library’s main component in the document that publishes it', async () => {
  const { editor, componentId, library } = await bucketInstance()
  const opened = vi
    .spyOn(storageTabs, 'openStorageDocumentInNewTab')
    .mockImplementation(async () => {
      const opened = createEditorStore(library)
      editors.push(opened)
      return opened
    })

  await openLibraryMainComponent(editor, componentId)

  expect(opened.mock.calls.map(([document, location]) => [document.id, location])).toEqual([
    ['kit-document', { providerId: 's3-compatible', profileId: 'team' }]
  ])
})

test('hears no request to go to a main component once the watch is stopped', async () => {
  const { editor, componentId } = await bucketInstance()
  const instance = editor.graph.createInstance(componentId, editor.graph.getPages()[0].id)
  if (!instance) throw new Error('Expected the instance')
  const opened = vi.spyOn(storageTabs, 'openStorageDocumentInNewTab')
  const active = useActiveEditorStoreRef()
  const before = active.value
  setActiveEditorStore(editor)
  try {
    watchLibraryMainComponents()()
    editor.select([instance.id])
    await editor.goToMainComponent()
    await settle()
    expect(opened).not.toHaveBeenCalled()
  } finally {
    active.value = before
  }
})

test('opens a bucket library from the place the request began in', async () => {
  const { editor, componentId, library, getDocumentMetadata } = await bucketInstance()
  // The document is saved elsewhere while the library's document is looked up.
  getDocumentMetadata.mockImplementation(async () => {
    editor.setStorageDocumentSource({ ...SCREENS, profileId: 'other' }, 'Screens')
    return { name: 'Kit', updatedAt: '' }
  })
  const opened = vi
    .spyOn(storageTabs, 'openStorageDocumentInNewTab')
    .mockImplementation(async () => {
      const opened = createEditorStore(library)
      editors.push(opened)
      return opened
    })

  await openLibraryMainComponent(editor, componentId)

  expect(opened.mock.calls.map(([, location]) => location)).toEqual([
    { providerId: 's3-compatible', profileId: 'team' }
  ])
})
