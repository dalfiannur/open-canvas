import { useOnline } from '@vueuse/core'
import { markRaw, reactive, shallowRef, type Raw } from 'vue'

import { whenDocumentOpened } from '@/app/editor/preparation/opened'
import type { EditorStore } from '@/app/editor/session'
import { openSettingsDialog } from '@/app/settings/dialog'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import { followUpload } from '@/app/storage/sync'

import { saveDestination } from './destination'
import type { SaveDestination, SaveFailure, SaveToState } from './model'
import { writeDocumentTo } from './write'

/** One Save to, from the request until the document is there. */
export type SaveToSession = {
  /** Kept raw: the session is reactive, and the store has refs of its own. */
  store: Raw<EditorStore>
  destination: SaveDestination
  name: string
  state: SaveToState
  /** The dialog shows when the save is slow or failed. */
  open: boolean
  /** Stops following the upload once the person closes the dialog; the upload goes on. */
  following: AbortController
}

/** How long a save runs before the dialog shows its progress. */
const QUIET_SAVE_MS = 1000

/** The Save to the dialog shows, if any. */
export const saveToSession = shallowRef<SaveToSession | null>(null)

const online = useOnline()

function fail(session: SaveToSession, reason: SaveFailure): void {
  session.state = { kind: 'error', reason }
  session.open = true
}

/**
 * Save to: straight to the storage bucket, or the settings where one is set up while there is
 * none. While a save is on its way, it shows that one instead.
 */
export async function openSaveTo(store: EditorStore): Promise<void> {
  // Until a document opening is in, its tab holds a placeholder, which is not what gets saved.
  if (!(await whenDocumentOpened(store))) return
  const current = saveToSession.value
  if (current?.state.kind === 'saving' && !current.following.signal.aborted) {
    current.open = true
    return
  }
  const destination = await saveDestination()
  if (!destination) {
    openSettingsDialog('storage')
    return
  }
  saveToSession.value = reactive<SaveToSession>({
    store: markRaw(store),
    destination,
    name: store.state.documentName || 'Untitled',
    state: { kind: 'ready' },
    open: false,
    following: markRaw(new AbortController())
  })
  await confirmSaveTo()
}

/**
 * Saves the document to its destination and follows its upload until it is there. The tab moves
 * to the saved copy at once; the file it came from is left as it was.
 */
export async function confirmSaveTo(): Promise<void> {
  const session = saveToSession.value
  const name = session?.name.trim()
  if (!session || !name) return
  if (session.state.kind === 'saving') return
  if (!online.value) return fail(session, 'offline')

  session.state = { kind: 'saving', sentBytes: 0, totalBytes: 0 }
  const slow = setTimeout(() => {
    session.open = true
  }, QUIET_SAVE_MS)
  try {
    const binding = await writeDocumentTo(session.store, session.destination.location, name)
    if (!binding) return fail(session, 'unavailable')
    const meta = await getLocalCanvasStore().getMeta(binding.documentId)
    const totalBytes = meta?.figSize ?? 0
    const outcome = await followUpload(binding.documentId, {
      signal: session.following.signal,
      onProgress: (sent) => {
        session.state = { kind: 'saving', sentBytes: sent * totalBytes, totalBytes }
      }
    })
    if (outcome === 'failed') return fail(session, 'unavailable')
    session.state = { kind: 'ready' }
    session.open = false
  } finally {
    clearTimeout(slow)
  }
}

/** Closes the dialog; a save on its way goes on in the background. */
export function closeSaveTo(): void {
  const session = saveToSession.value
  if (!session) return
  session.following.abort()
  session.open = false
}
