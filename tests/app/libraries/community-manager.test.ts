import { afterAll, afterEach, beforeAll, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import { useLibraryService } from '@/app/libraries'
import { libraryManagerOpen } from '@/app/libraries/manager'

import { pressEscape } from '#tests/helpers/components/authoring'
import {
  insertAsset,
  installLibraryDom,
  mountLibraryChrome,
  openManager,
  showAssetList,
  until
} from '#tests/helpers/components/libraries'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import { communityGallery } from '#tests/helpers/libraries/gallery'
import { instanceComponentNames } from '#tests/helpers/libraries/store'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted?.store.dispose()
  mounted = undefined
  libraryManagerOpen.value = false
  useLibraryService().places.useCommunity(null)
  vi.restoreAllMocks()
})

/** The region Manage libraries lists community libraries in. */
const communityRegion = (manager: HTMLElement) =>
  expectDefined(
    [...manager.querySelectorAll('section')].find(
      (element) => element.querySelector('h3')?.textContent?.trim() === 'Community'
    ),
    'Community group'
  )

test('uses a community gallery library beside the document’s own, read-only', async () => {
  const gallery = await communityGallery()
  useLibraryService().places.useCommunity(gallery.catalog)
  const panel = await mountLibraryChrome(createEditorStore())
  mounted = panel
  const manager = await openManager(panel)
  await until(panel, () => manager.textContent?.includes('shadcn/ui') === true, 'the gallery')
  const community = communityRegion(manager)
  expect(community.textContent).toContain('shadcn/ui')
  expect(community.textContent).toContain('MIT License')
  button(community, 'Enable library').click()
  await until(
    panel,
    () => communityRegion(manager).textContent?.includes('Disable library') === true,
    'the library to be enabled'
  )
  await pressEscape(panel)

  await showAssetList(panel)
  await insertAsset(panel, 'Badge')
  expect(instanceComponentNames(panel.store)).toEqual(['Badge'])
  expect(gallery.unanswered.filter((path) => path.includes('/community/'))).toEqual([])
})
