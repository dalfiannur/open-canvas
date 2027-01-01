import 'fake-indexeddb/auto'
import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test'

import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'

import { moveRenamedStorage } from '@/app/storage/renamed/move'
import { keptDatabases } from '@/app/storage/renamed/storage'

class MemoryStorage implements Storage {
  readonly #entries = new Map<string, string>()
  get length() {
    return this.#entries.size
  }
  key(index: number) {
    return [...this.#entries.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.#entries.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.#entries.set(key, value)
  }
  removeItem(key: string) {
    this.#entries.delete(key)
  }
  clear() {
    this.#entries.clear()
  }
}

const storage = new MemoryStorage()

async function databaseNames(): Promise<(string | undefined)[]> {
  return (await indexedDB.databases()).map((database) => database.name)
}

async function oldChats(): Promise<void> {
  const database = await openDB('open-pencil-chats', 3, {
    upgrade(upgrading) {
      const chats = upgrading.createObjectStore('chats', { keyPath: 'id' })
      chats.createIndex('by-document', 'document')
      upgrading.createObjectStore('files')
      upgrading.createObjectStore('log', { autoIncrement: true })
    }
  })
  await database.put('chats', { id: 'a', document: 'd1' })
  await database.put('chats', { id: 'b', document: 'd2' })
  await database.put('files', new Uint8Array([1, 2, 3]), 'a/1')
  await database.add('log', 'first')
  await database.add('log', 'second')
  database.close()
}

const sharedFactory = globalThis.indexedDB

beforeEach(() => {
  storage.clear()
  globalThis.indexedDB = new IDBFactory()
})

afterAll(() => {
  globalThis.indexedDB = sharedFactory
})

test('settings move to the new names, without what is fetched again', async () => {
  storage.setItem('open-pencil:theme', 'dark')
  storage.setItem('open-pencil-locale', 'de')
  storage.setItem('open-pencil:cache:v1:models', '[]')
  storage.setItem('elsewhere', 'kept')
  await moveRenamedStorage({ storage, removeOld: true })

  expect(storage.getItem('opencanvas:theme')).toBe('dark')
  expect(storage.getItem('opencanvas-locale')).toBe('de')
  expect(storage.getItem('opencanvas:cache:v1:models')).toBeNull()
  expect(storage.getItem('open-pencil:theme')).toBeNull()
  expect(storage.getItem('open-pencil:cache:v1:models')).toBeNull()
  expect(storage.getItem('elsewhere')).toBe('kept')
})

test('a database moves with its version, indexes, keys, and records', async () => {
  await oldChats()
  await moveRenamedStorage({ storage, removeOld: true })

  expect(await databaseNames()).toEqual(['opencanvas-chats'])
  const database = await openDB('opencanvas-chats')
  expect(database.version).toBe(3)
  expect(await database.getAllFromIndex('chats', 'by-document', 'd2')).toEqual([
    { id: 'b', document: 'd2' }
  ])
  expect(await database.get('files', 'a/1')).toEqual(new Uint8Array([1, 2, 3]))
  expect(await database.add('log', 'third')).toBe(3)
  database.close()
})

test('a browser keeps the old copy, and does not move it again over newer work', async () => {
  storage.setItem('open-pencil:theme', 'dark')
  await oldChats()
  await moveRenamedStorage({ storage, removeOld: false })
  expect(storage.getItem('open-pencil:theme')).toBe('dark')
  expect(await databaseNames()).toContain('open-pencil-chats')

  const database = await openDB('opencanvas-chats')
  await database.delete('chats', 'a')
  database.close()
  await moveRenamedStorage({ storage, removeOld: false })
  const again = await openDB('opencanvas-chats')
  expect(await again.getAllKeys('chats')).toEqual(['b'])
  again.close()
})

test('a copy an earlier start did not finish is replaced', async () => {
  await oldChats()
  const partial = await openDB('opencanvas-chats', 1, {
    upgrade: (upgrading) => upgrading.createObjectStore('chats', { keyPath: 'id' })
  })
  partial.close()
  await moveRenamedStorage({ storage, removeOld: true })
  const database = await openDB('opencanvas-chats')
  expect(await database.count('chats')).toBe(2)
  expect(await database.count('files')).toBe(1)
  database.close()
})

test('a database that cannot be copied stays whole under its old name until it can', async () => {
  await oldChats()
  const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
  const put = spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  try {
    await moveRenamedStorage({ storage, removeOld: true })
  } finally {
    put.mockRestore()
    warn.mockRestore()
  }
  expect(keptDatabases(storage)).toEqual(['chats'])
  const old = await openDB('open-pencil-chats')
  expect(await old.count('chats')).toBe(2)
  old.close()

  await moveRenamedStorage({ storage, removeOld: true })
  expect(keptDatabases(storage)).toEqual([])
  expect(await databaseNames()).toEqual(['opencanvas-chats'])
})
