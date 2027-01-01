import * as v from 'valibot'

import { DATABASES, type DatabaseID } from '@/app/storage/idb/names'

/** What each database was called while the app was OpenPencil; only databases that hold data. */
export const OLD_DATABASES: Partial<Record<DatabaseID, string>> = {
  chats: 'open-pencil-chats',
  credentials: 'open-pencil-credentials',
  libraries: 'open-pencil-libraries',
  libraryFiles: 'open-pencil-library-files',
  localCanvas: 'open-pencil-cloud-local',
  localCanvasCovers: 'open-pencil-cloud-local-covers',
  outbox: 'open-pencil-cloud-outbox',
  recovery: 'open-pencil-recovery',
  diagnostics: 'open-pencil-diagnostics',
  skills: 'open-pencil-skills'
}

const STATE_KEY = 'opencanvas:storage-renamed'

/** The databases still under their old names, once the move has run. */
const movedStateSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(v.picklist(Object.keys(DATABASES) as DatabaseID[]))
)

/** The databases the last move left under their old names, or null where no move has run. */
export function readMoveState(storage: Storage): DatabaseID[] | null {
  const state = v.safeParse(movedStateSchema, storage.getItem(STATE_KEY))
  return state.success ? state.output : null
}

export function writeMoveState(storage: Storage, kept: readonly DatabaseID[]): void {
  storage.setItem(STATE_KEY, JSON.stringify(kept))
}

export function browserStorage(): Storage | null {
  return 'window' in globalThis ? window.localStorage : null
}

/** The databases to open under their old names, which is none before a move has run. */
export function keptDatabases(storage?: Storage): readonly DatabaseID[] {
  try {
    const from = storage ?? browserStorage()
    return (from && readMoveState(from)) ?? []
  } catch {
    return []
  }
}
