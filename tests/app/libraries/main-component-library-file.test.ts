import { afterAll, afterEach, beforeAll, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'

import { parseFigFile } from '@open-pencil/core/io/formats/fig'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import { watchLibraryMainComponents } from '@/app/libraries/main-component'
import { libraryManagerOpen } from '@/app/libraries/manager'
import * as menuFiles from '@/app/shell/menu/files'

import { pressEscape } from '#tests/helpers/components/authoring'
import {
  enableLibrary,
  insertAsset,
  installLibraryDom,
  mountLibraryChrome,
  publishLibraryFile,
  showAssetList,
  until
} from '#tests/helpers/components/libraries'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { mockLibraryDisk } from '#tests/helpers/libraries/disk'
import { addComponent, selectedInstance } from '#tests/helpers/libraries/store'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted?.store.dispose()
  mounted = undefined
  libraryManagerOpen.value = false
  vi.restoreAllMocks()
})

test('go to main component opens the library’s own file at the component, from a new file too', async () => {
  const disk = mockLibraryDisk()
  const library = createEditorStore()
  addComponent(library, 'Badge')
  await publishLibraryFile(disk, library, '/disk/main-kit.fig', 'main-kit', 'Main kit')

  // The file opens as the Open dialog's file does, read from the disk.
  let opened: ReturnType<typeof createEditorStore> | undefined
  const open = vi.spyOn(menuFiles, 'openFileFromPath').mockImplementation(async (path) => {
    const file = expectDefined(disk.files.get(path), 'library file')
    opened = createEditorStore(await parseFigFile(file.bytes.slice().buffer))
    return opened
  })

  // A file created empty, never opened from disk.
  const panel = await mountLibraryChrome(createEditorStore())
  mounted = panel
  const stop = watchLibraryMainComponents()
  try {
    await enableLibrary(panel, 'Main kit')
    await pressEscape(panel)
    await showAssetList(panel)
    await insertAsset(panel, 'Badge')
    expect(selectedInstance(panel.store)?.type).toBe('INSTANCE')

    await panel.store.goToMainComponent()
    await until(
      panel,
      () => opened !== undefined && opened.state.selectedIds.size > 0,
      'the library file to open at the component'
    )
    expect(open.mock.calls.map(([path]) => path)).toEqual(['/disk/main-kit.fig'])
    const target = expectDefined(opened, 'library file')
    const selected = expectDefined(
      target.graph.getNode([...target.state.selectedIds][0] ?? ''),
      'selection'
    )
    expect({ name: selected.name, type: selected.type, copy: !!selected.librarySource }).toEqual({
      name: 'Badge',
      type: 'COMPONENT',
      copy: false
    })
  } finally {
    stop()
    opened?.dispose()
  }
})
