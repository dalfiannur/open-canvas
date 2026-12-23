import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { homeLocation } from '@/app/home/location'
import { writeStoragePreference } from '@/app/integrations/storage'
import { documentFigKey, documentMetaKey } from '@/app/integrations/storage/namespace'
import { appRuntimeConfig } from '@/app/runtime/config'
import { settingsDialogOpen, settingsDialogSection } from '@/app/settings/dialog'
import { createHomeTab } from '@/app/tabs'

import { removeAllTabs } from '#tests/helpers/components/app/shell'
import { HomeWindow } from '#tests/helpers/components/home'
import { openPopup, pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, popupEntry } from '#tests/helpers/components/query'
import {
  installStorage,
  resetSettingsState,
  settleUntil,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'
import { installMemoryBucket, type MemoryBucket } from '#tests/helpers/storage/bucket'
import { forgetBucketKeys, saveBucketKeys } from '#tests/helpers/storage/credentials'
import { clearToasts } from '#tests/helpers/toasts'

/**
 * Bun's own abort classes, as they were before the page shadowed them: storage requests hand their
 * stall watch's signal to Bun's `Request`, which refuses a signal of the page's.
 */
const runtimeAbort = { AbortController, AbortSignal }
let pageAbort: typeof runtimeAbort

let recentFilesWasAvailable: boolean
beforeAll(async () => {
  await installDom()
  installStorage()
  pageAbort = { AbortController, AbortSignal }
  Object.assign(globalThis, runtimeAbort)
  recentFilesWasAvailable = appRuntimeConfig.recentFiles
  appRuntimeConfig.recentFiles = true
})
afterAll(async () => {
  appRuntimeConfig.recentFiles = recentFilesWasAvailable
  Object.assign(globalThis, pageAbort)
  await wait(50)
  uninstallStorage()
  await uninstallDom()
})

let bucket: MemoryBucket
let restore: () => void
let mounted: MountedComponent | undefined
beforeEach(() => {
  ;({ bucket, restore } = installMemoryBucket())
  homeLocation.value = { kind: 'storage' }
})
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  removeAllTabs()
  restore()
  await forgetBucketKeys()
  homeLocation.value = { kind: 'recent' }
  for (const field of ['endpoint', 'bucket', 'region'])
    writeStoragePreference('s3-compatible', field, '')
  clearToasts()
  settingsDialogOpen.value = false
  resetSettingsState()
})

async function connectBucket(): Promise<void> {
  const fields = { endpoint: 'https://s3.example.com', bucket: 'designs', region: 'auto' }
  for (const [field, value] of Object.entries(fields))
    writeStoragePreference('s3-compatible', field, value)
  await saveBucketKeys()
}

async function showWorkspace() {
  createHomeTab()
  const home = await mountInStore(HomeWindow)
  mounted = home
  await settleFully(home)
  return home
}

const listed = (home: MountedComponent) =>
  [...home.root.querySelectorAll('[data-slot=document-entry] [data-slot=name]')].map(
    (name) => name.textContent
  )

async function listedAfterLoad(home: MountedComponent, count: number): Promise<(string | null)[]> {
  for (let attempt = 0; attempt < 100 && listed(home).length < count; attempt++) {
    await wait(20)
    await settleFully(home)
  }
  return listed(home)
}

test('an unconfigured storage workspace directs the person to Settings', async () => {
  const home = await showWorkspace()

  // The workspace reads the saved connection before it knows none is configured.
  await settleUntil(home, () => home.root.textContent.includes('Configure storage before'))
  expect(home.root.textContent).toContain('Configure storage before using this workspace.')
  expect(listed(home)).toEqual([])
  expect(bucket.requests).toEqual([])

  const prompt = expectDefined(
    [...home.root.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Configure storage'))
  )
  pressMouse(button(expectDefined(prompt.parentElement), 'Settings'))
  expect(settingsDialogOpen.value).toBe(true)
  expect(settingsDialogSection.value).toBe('storage')
})

test('lists the bucket’s documents by name', async () => {
  await connectBucket()
  bucket.addDocument('poster', new Uint8Array([1]), 'Poster')
  bucket.addDocument('flyer', new Uint8Array([1]), 'Flyer')
  const home = await showWorkspace()

  expect((await listedAfterLoad(home, 2)).toSorted()).toEqual(['Flyer', 'Poster'])
  expect(home.root.textContent).not.toContain('Configure storage')
})

test('Delete removes a stored document from the bucket and the list', async () => {
  await connectBucket()
  bucket.addDocument('poster', new Uint8Array([1]), 'Poster')
  bucket.addDocument('flyer', new Uint8Array([1]), 'Flyer')
  const home = await showWorkspace()
  expect(await listedAfterLoad(home, 2)).toHaveLength(2)

  await openPopup(home, button(home.root, 'Actions for Poster'))
  pressMouse(popupEntry('menuitem', 'Delete'))
  await settleFully(home)
  pressMouse(button(document.body, 'Delete'))
  for (let attempt = 0; attempt < 100 && bucket.objects.has(documentFigKey('poster')); attempt++) {
    await wait(20)
    await settleFully(home)
  }

  expect(listed(home)).not.toContain('Poster')
  expect(bucket.objects.has(documentFigKey('poster'))).toBe(false)
  expect(bucket.objects.has(documentMetaKey('poster'))).toBe(false)
  expect(bucket.objects.has(documentFigKey('flyer'))).toBe(true)
})
