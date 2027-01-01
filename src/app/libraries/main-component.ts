import { watch } from 'vue'

import type { LibraryLocation, SceneNode } from '@open-pencil/scene-graph'
import { errorMessage } from '@open-pencil/std/errors'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import { storageLocationOf } from '@/app/integrations/storage/location'
import type {
  StorageAdapter,
  StorageDocument,
  StorageDocumentBinding
} from '@/app/integrations/storage/types'
import { openLibraryBrowser } from '@/app/libraries/browser/request'
import { documentBucket, inBucket } from '@/app/libraries/places/bucket'
import { keptFileFor, libraryFilePath, type FileLocation } from '@/app/libraries/places/files'
import { openFileFromPath } from '@/app/shell/menu/files'
import { toast } from '@/app/shell/ui'
import { openFileInNewTab } from '@/app/tabs/open/file'
import { openStorageDocumentInNewTab } from '@/app/tabs/open/storage'
import { isTauri } from '@/app/tauri/env'

/**
 * Opens `documentId`, kept where `binding`, `editor`'s document's place when the request began,
 * says, in a bucket: at the place's current metadata, so a copy this device synced earlier opens
 * only while it is current; offline, or with none, the copy this device keeps opens. The place
 * stays the one the request began in, though the document is saved elsewhere meanwhile.
 */
async function openKeptDocument(
  editor: EditorStore,
  binding: StorageDocumentBinding,
  adapter: StorageAdapter,
  documentId: string,
  libraryId: string
): Promise<EditorStore | null> {
  const current = await adapter.getDocumentMetadata?.(documentId).catch(() => null)
  const name = editor.graph.enabledLibraries.get(libraryId)?.name ?? libraryId
  const document: StorageDocument = current
    ? { id: documentId, ...current, metadataAuthoritative: true }
    : { id: documentId, name, updatedAt: '' }
  return openStorageDocumentInNewTab(document, storageLocationOf(binding))
}

/** Opens the library file `location` names: on the desktop by its path, in a browser as given. */
async function openLibraryFile(
  editor: EditorStore,
  libraryId: string,
  location: FileLocation
): Promise<EditorStore | null> {
  if (isTauri()) {
    const path = libraryFilePath(editor, location)
    // A file the app was not given yet is asked for in the Open dialog, starting at it.
    return path ? ((await openFileFromPath(path, { askAgain: true })) ?? null) : null
  }
  const kept = await keptFileFor(libraryId, location)
  if (!kept) return null
  if ((await kept.handle.queryPermission?.({ mode: 'read' })) === 'prompt') {
    await kept.handle.requestPermission?.({ mode: 'read' })
  }
  return openFileInNewTab(await kept.handle.getFile(), { handle: kept.handle })
}

/**
 * Opens the document a library lives in, where `editor`'s document says it is: a library file or
 * a document in its bucket; null for a library with no document to open here.
 */
async function openLibraryDocument(
  editor: EditorStore,
  libraryId: string,
  location: LibraryLocation | undefined
): Promise<EditorStore | null> {
  if (location?.kind === 'file') return openLibraryFile(editor, libraryId, location)
  if (location?.kind !== 'bucket') return null
  // Only the bucket the document is kept in: one it was moved away from is not reachable.
  const bucket = documentBucket(editor)
  const binding = editor.getStorageBinding()
  if (!bucket || !binding || !inBucket(bucket, location)) return null
  return openKeptDocument(editor, binding, bucket.adapter, location.documentId, libraryId)
}

/** The component in the library's document that `copy` is a copy of, loading pages to find it. */
async function findOriginal(library: EditorStore, copy: SceneNode): Promise<SceneNode | null> {
  const layerId = copy.libraryLayerId
  if (!layerId) return null
  const find = () =>
    [...library.graph.getAllNodes()].find(
      (node) =>
        (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') &&
        (node.source.id ?? node.id) === layerId
    ) ?? null
  const loaded = find()
  if (loaded) return loaded
  for (const page of library.graph.getPages()) {
    await library.loadPageNodes(page.id)
    const found = find()
    if (found) return found
  }
  return null
}

/**
 * Goes to the library's own file at the component an instance's main component copies, where the
 * person edits it, as Figma opens a library file; where there is no file to open, the component
 * browser shows the library.
 */
export async function openLibraryMainComponent(
  editor: EditorStore,
  componentId: string
): Promise<void> {
  const copy = editor.graph.getNode(componentId)
  const source = copy?.librarySource
  if (!copy || !source) return
  const { libraryId } = source.identity
  const location = editor.graph.enabledLibraries.get(libraryId)?.location
  const library = await openLibraryDocument(editor, libraryId, location)
  if (!library) {
    openLibraryBrowser({ libraryId })
    return
  }
  const original = await findOriginal(library, copy)
  if (original) await library.focusComponent(original.id)
}

/**
 * Has every document's Go to main component open a library's own file: each document is watched
 * once it is first shown, whether opened from a file or created empty. Returns what stops it.
 */
export function watchLibraryMainComponents(): () => void {
  const watched = new WeakSet<EditorStore>()
  const unsubscribers: Array<() => void> = []
  const stopWatching = watch(
    useActiveEditorStoreRef(),
    (editor) => {
      if (!editor || watched.has(editor)) return
      watched.add(editor)
      unsubscribers.push(
        editor.onEditorEvent('component:library-main-requested', (componentId) => {
          // A library file gone since it was given, for one, is said, not a click doing nothing.
          openLibraryMainComponent(editor, componentId).catch((cause: unknown) => {
            toast.error(notificationMessages.get().operationFailed({ error: errorMessage(cause) }))
          })
        })
      )
    },
    { immediate: true }
  )
  // Stopped, it hears no document's requests, and a watch started again hears each anew.
  return () => {
    stopWatching()
    for (const unsubscribe of unsubscribers.splice(0)) unsubscribe()
  }
}
