import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'
import { closeTab } from '@/app/tabs'
import ColorSpaceBanner from '@/components/canvas/ColorSpaceBanner.vue'

import { settleFully, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { openDocumentTab } from '#tests/helpers/components/view-menu'

beforeAll(installDom)
afterAll(uninstallDom)

let banner: MountedComponent | undefined
let tabId: string | undefined
afterEach(async () => {
  banner?.unmount()
  banner = undefined
  if (tabId) void closeTab(tabId, 'discard')
  tabId = undefined
  await wait(30)
})

/** The notice the page shows, which names Display-P3, or null while there is none. */
function notice(root: ParentNode): HTMLElement | null {
  return (
    [...root.querySelectorAll<HTMLElement>('[role=status]')].find((element) =>
      element.textContent?.includes('Display-P3')
    ) ?? null
  )
}

test('warns when a Display-P3 document cannot be presented in wide gamut', async () => {
  const store = createEditorStore()
  tabId = openDocumentTab(store)
  // The surface reports what it presents: this project renders through SwiftShader or WebKit, so
  // wide gamut is unavailable and an sRGB buffer is what a Display-P3 document gets.
  store.state.canvasPresentation = 'srgb'
  banner = await mountInStore(ColorSpaceBanner, {}, store)
  await settleFully(banner)

  // New documents are sRGB, so this notice only applies once a document declares Display P3.
  expect(notice(banner.root)).toBeNull()
  expect(store.graph.documentColorSpace).toBe('srgb')

  store.setDocumentColorSpace('display-p3')
  await settleFully(banner)
  expect(notice(banner.root)?.textContent).toContain('Display-P3')

  store.setDocumentColorSpace('srgb')
  await settleFully(banner)
  expect(notice(banner.root)).toBeNull()
})

test('says nothing when the canvas presents the document in Display P3', async () => {
  const store = createEditorStore()
  tabId = openDocumentTab(store)
  store.state.canvasPresentation = 'display-p3'
  store.setDocumentColorSpace('display-p3')
  banner = await mountInStore(ColorSpaceBanner, {}, store)
  await settleFully(banner)

  expect(notice(banner.root)).toBeNull()
})
