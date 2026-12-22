import { afterAll, afterEach, beforeAll, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import { libraryManagerOpen } from '@/app/libraries/manager'
import * as libraryFiles from '@/app/libraries/places/files'
import { toast } from '@/app/shell/ui'

import { pressEscape } from '#tests/helpers/components/authoring'
import {
  allByTestId,
  byTestId,
  enableLibrary,
  insertAsset,
  installLibraryDom,
  mountLibraryChrome,
  openManager,
  publishLibraryFile,
  showAssetList,
  until
} from '#tests/helpers/components/libraries'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { mockLibraryDisk } from '#tests/helpers/libraries/disk'
import { drawnCentre } from '#tests/helpers/libraries/pixels'
import { addComponent, libraryLocation, selectedInstance } from '#tests/helpers/libraries/store'
import { clearToasts } from '#tests/helpers/toasts'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

const RED = { r: 1, g: 0, b: 0, a: 1 }

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted?.store.dispose()
  mounted = undefined
  libraryManagerOpen.value = false
  vi.restoreAllMocks()
  clearToasts()
})

const banner = () => document.querySelector<HTMLElement>('[data-test-id="library-status-banner"]')

test('says which library a file can’t find, and finds it again where the person picks it', async () => {
  const disk = mockLibraryDisk()
  const status = createEditorStore()
  addComponent(status, 'Status button', RED)
  await publishLibraryFile(disk, status, '/disk/status-kit.fig', 'status-kit', 'Status kit')
  const other = createEditorStore()
  addComponent(other, 'Other button')
  await publishLibraryFile(disk, other, '/disk/other-kit.fig', 'other-kit', 'Other kit')

  const panel = await mountLibraryChrome(createEditorStore())
  mounted = panel
  const { store } = panel
  const { manager, row } = await enableLibrary(panel, 'Status kit')
  expect(byTestId('library-place', row).textContent?.trim()).toBe('/disk/status-kit.fig')
  await pressEscape(panel)
  // An instance of the library's component, which the document keeps a copy of.
  await showAssetList(panel)
  await insertAsset(panel, 'Status button')
  expect(selectedInstance(store)?.type).toBe('INSTANCE')
  const instance = expectDefined(selectedInstance(store), 'instance').id
  const drawn = await drawnCentre(store, instance)
  expect(drawn.slice(0, 3)).toEqual([255, 0, 0])
  const placed = { kind: 'file', path: '/disk/status-kit.fig' } as const
  expect(libraryLocation(store, 'status-kit')).toEqual(placed)

  // A computer that lost the file, reading the document's libraries again.
  const kit = expectDefined(disk.files.get('/disk/status-kit.fig'), 'library file')
  disk.files.delete('/disk/status-kit.fig')
  // The app notes a library it can't read as it reads the document's libraries.
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  await openManager(panel)
  await pressEscape(panel)
  await until(panel, () => !document.body.contains(manager), 'Manage libraries to close')
  await until(panel, () => banner() !== null, 'the status banner')
  const issues = allByTestId('library-status-issue', expectDefined(banner(), 'banner'))
  expect(issues).toHaveLength(1)
  expect(issues[0]?.getAttribute('data-problem')).toBe('missing')
  expect(byTestId('library-status-locate', expectDefined(banner(), 'banner'))).toBeDefined()
  // The copies the file holds still draw meanwhile.
  expect(await drawnCentre(store, instance)).toEqual(drawn)

  // Another library's file is refused, and the document still names its own.
  const pick = vi.spyOn(libraryFiles, 'pickLibraryFile')
  pick.mockResolvedValue({ path: '/disk/other-kit.fig' })
  byTestId('library-status-locate', expectDefined(banner(), 'banner')).click()
  // The refusal is reported as an error.
  await until(
    panel,
    () => toast.toasts.value.filter((entry) => entry.variant === 'error').length === 1,
    'the refusal'
  )
  expect(
    allByTestId('library-status-issue', expectDefined(banner(), 'banner'))[0]?.getAttribute(
      'data-problem'
    )
  ).toBe('missing')
  expect(libraryLocation(store, 'status-kit')).toEqual(placed)

  // The file is back, and the person picks it.
  disk.files.set('/disk/status-kit.fig', kit)
  pick.mockResolvedValue({ path: '/disk/status-kit.fig' })
  byTestId('library-status-locate', expectDefined(banner(), 'banner')).click()
  await until(panel, () => banner() === null, 'the banner to go')
  expect(libraryLocation(store, 'status-kit')).toEqual(placed)
})
