import { deleteDB, openDB, type IDBPDatabase } from 'idb'

import { DATABASES, type DatabaseID } from '@/app/storage/idb/names'
import { IS_TAURI } from '@/constants'

import { browserStorage, OLD_DATABASES, readMoveState, writeMoveState } from './storage'

const OLD_KEY = /^open-pencil([:-])/
/** Fetched again when missing, and large enough to run the new keys out of room. */
const OLD_CACHE_PREFIX = 'open-pencil:cache:'
const MOVE_LOCK = 'opencanvas-storage-renamed'

/** Sets a key, making room by removing the old one first when storage is full. */
function moveEntry(storage: Storage, oldKey: string, key: string, value: string): void {
  try {
    storage.setItem(key, value)
  } catch {
    storage.removeItem(oldKey)
    try {
      storage.setItem(key, value)
    } catch (error) {
      storage.setItem(oldKey, value)
      throw error
    }
  }
}

/** Copies the settings kept under the old name, leaving any the app has since written. */
function moveLocalStorage(storage: Storage, removeOld: boolean): void {
  const oldKeys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter(
    (key) => key !== null && OLD_KEY.test(key)
  ) as string[]
  for (const oldKey of oldKeys) {
    const key = oldKey.replace(OLD_KEY, 'opencanvas$1')
    const value = storage.getItem(oldKey)
    if (value === null) continue
    if (!oldKey.startsWith(OLD_CACHE_PREFIX) && storage.getItem(key) === null) {
      moveEntry(storage, oldKey, key, value)
    }
    if (removeOld) storage.removeItem(oldKey)
  }
}

/** The old database, or null when there is none; opening one that is missing would create it. */
async function openOld(name: string): Promise<IDBPDatabase | null> {
  const databases = await indexedDB.databases()
  return databases.some((database) => database.name === name) ? openDB(name) : null
}

interface StoreShape {
  name: string
  options: IDBObjectStoreParameters
  indexes: { name: string; keyPath: string | string[]; options: IDBIndexParameters }[]
}

/** The stores and indexes of a database, read before an upgrade, which outlives the transaction. */
function readShape(database: IDBPDatabase): StoreShape[] {
  const transaction = database.transaction([...database.objectStoreNames])
  return [...database.objectStoreNames].map((name) => {
    const store = transaction.objectStore(name)
    return {
      name,
      options: { keyPath: store.keyPath, autoIncrement: store.autoIncrement },
      indexes: [...store.indexNames].map((indexName) => {
        const { keyPath, multiEntry, unique } = store.index(indexName)
        return { name: indexName, keyPath, options: { multiEntry, unique } }
      })
    }
  })
}

/** An empty database with the old one's version, stores, and indexes. */
function createLike(old: IDBPDatabase, name: string): Promise<IDBPDatabase> {
  const shape = readShape(old)
  return openDB(name, old.version, {
    upgrade(database) {
      for (const source of shape) {
        const store = database.createObjectStore(source.name, source.options)
        for (const index of source.indexes)
          store.createIndex(index.name, index.keyPath, index.options)
      }
    }
  })
}

/** Copies every record, one at a time so that large files never sit in memory together. */
async function copyRecords(old: IDBPDatabase, copy: IDBPDatabase): Promise<void> {
  for (const storeName of old.objectStoreNames) {
    const keys = await old.getAllKeys(storeName)
    for (const key of keys) {
      const value: unknown = await old.get(storeName, key)
      const transaction = copy.transaction(storeName, 'readwrite')
      const inline = transaction.store.keyPath !== null
      await Promise.all([transaction.store.put(value, inline ? undefined : key), transaction.done])
    }
    const copied = await copy.count(storeName)
    if (copied !== keys.length) {
      throw new Error(`Copied ${copied} of ${keys.length} records of ${old.name}/${storeName}`)
    }
  }
}

/**
 * Moves a database to its new name. The app has not opened the new one while its old name is still
 * to be moved, so whatever is there is a copy an earlier run did not finish, and is replaced.
 */
async function moveDatabase(oldName: string, name: string, removeOld: boolean): Promise<void> {
  const old = await openOld(oldName)
  if (!old) return
  try {
    if (old.objectStoreNames.length > 0) {
      await deleteDB(name)
      const copy = await createLike(old, name)
      try {
        await copyRecords(old, copy)
      } finally {
        copy.close()
      }
    }
  } finally {
    old.close()
  }
  if (removeOld) await deleteDB(oldName)
}

async function move(storage: Storage, removeOld: boolean): Promise<void> {
  const state = readMoveState(storage)
  if (state?.length === 0) return
  if (!state) moveLocalStorage(storage, removeOld)
  const kept: DatabaseID[] = []
  for (const id of state ?? (Object.keys(OLD_DATABASES) as DatabaseID[])) {
    const oldName = OLD_DATABASES[id]
    if (!oldName) continue
    try {
      await moveDatabase(oldName, DATABASES[id], removeOld)
    } catch (error) {
      console.warn(`[Storage] ${oldName} keeps its old name until the next start`, error)
      kept.push(id)
    }
  }
  writeMoveState(storage, kept)
}

/**
 * Moves what the app stored while it was called OpenPencil to its names since: settings in
 * localStorage, and the databases of chats, credentials, documents, and unsaved work. It runs once,
 * before anything reads storage. A database that cannot be copied whole stays in use under its old
 * name, and the next start tries again.
 *
 * `removeOld` deletes what was moved, as the desktop app does. A browser keeps it, since another tab may still run the
 * version that writes there.
 */
export async function moveRenamedStorage({
  storage = browserStorage(),
  removeOld = IS_TAURI
}: { storage?: Storage | null; removeOld?: boolean } = {}): Promise<void> {
  if (!storage) return
  if (readMoveState(storage)?.length === 0) return
  // Missing where the page is not a secure context, such as over plain HTTP on a local network.
  const locks = (navigator as Partial<Navigator>).locks
  await (locks
    ? locks.request(MOVE_LOCK, () => move(storage, removeOld))
    : move(storage, removeOld))
}
