import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'bun:test'

import { defineComponent, h } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { openURLDialogOpen } from '@/app/document/io/url/dialog'
import * as remoteFetchModule from '@/app/document/io/url/fetch'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { toast } from '@/app/shell/ui'
import * as tabsModule from '@/app/tabs'
import { activeTab, createTab, getTabsSnapshot } from '@/app/tabs'
import OpenURLDialog from '@/components/document/open-url/OpenURLDialog.vue'
import AppMenu from '@/components/shell/AppMenu.vue'

import { fetchAnswering, removeAllTabs, until } from '#tests/helpers/components/app-shell'
import { PNG } from '#tests/helpers/components/images'
import { pressMouse, settleFully, typeIntoInput, wait } from '#tests/helpers/components/interact'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  controlNamed,
  controlsNamed,
  fieldLabelled
} from '#tests/helpers/components/settings-dialog'
import { menuEntry, openMenuBarMenu } from '#tests/helpers/components/view-menu'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

const SITE = 'https://site.example.test'

beforeAll(installLibraryDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

const Window = defineComponent({ setup: () => () => h('div', [h(AppMenu), h(OpenURLDialog)]) })

let mounted: MountedComponent | undefined
beforeEach(async () => {
  createTab()
  mounted = await mountInStore(Window, {}, activeTab.value?.store)
})
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  openURLDialogOpen.value = false
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  for (const entry of toast.toasts.value) toast.remove(entry.id)
  removeAllTabs()
  vi.restoreAllMocks()
})

/** Answers the web address with `body`, as the site's server would. */
function serve(contentType: string, body: BodyInit) {
  return vi
    .spyOn(remoteFetchModule, 'remoteFetch')
    .mockImplementation(
      fetchAnswering(() =>
        Promise.resolve(new Response(body, { headers: { 'content-type': contentType } }))
      )
    )
}

async function openDialog() {
  const panel = expectDefined(mounted)
  await openMenuBarMenu(panel, 'File')
  pressMouse(menuEntry('menuitem', 'Open from URL…'))
  await settleFully(panel)
  return controlNamed('dialog', 'Open from URL', document.body, false)
}

/** Types an address in the open dialog and presses Open. */
async function submit(dialog: HTMLElement, address: string) {
  const field = fieldLabelled<HTMLInputElement>('Address', dialog)
  typeIntoInput(field, address)
  await expectDefined(mounted).settle()
  pressMouse(button(dialog, 'Open'))
  await settleFully(expectDefined(mounted))
}

const documentTabs = () => getTabsSnapshot().filter((tab) => tab.kind === 'document')
const failureNotices = () => toast.toasts.value.filter((entry) => entry.variant === 'error')
const dialogOpen = () => controlsNamed('dialog', 'Open from URL', document.body, false).length > 0

/** The dialog stays open with an alert saying why, and no document was opened. */
function expectRefused(dialog: HTMLElement, tabsBefore: number) {
  expect(dialog.querySelector('[role=alert]')?.textContent).toBeTruthy()
  expect(fieldLabelled<HTMLInputElement>('Address', dialog).disabled).toBe(false)
  expect(documentTabs()).toHaveLength(tabsBefore)
}

test('an address that holds a picture opens it in a new design', async () => {
  serve('image/png', PNG)
  const before = documentTabs().length
  const dialog = await openDialog()

  await submit(dialog, `${SITE}/photo.png`)
  await until(() => documentTabs().length === before + 1)

  // The new design places the picture once its canvas is ready.
  const tab = expectDefined(activeTab.value)
  await attachCanvas(tab.store)
  tab.store.markCanvasReady()
  await until(() => tab.store.graph.getChildren(tab.store.state.currentPageId).length > 0)

  expect(dialogOpen()).toBe(false)
  const placed = tab.store.graph.getChildren(tab.store.state.currentPageId)
  expect(placed.map((node) => node.fills.map((fill) => fill.type))).toEqual([['IMAGE']])
})

test('a picture that cannot be read leaves no empty design behind', async () => {
  serve('image/svg+xml', 'not an svg')
  const before = documentTabs().length
  const dialog = await openDialog()

  await submit(dialog, `${SITE}/broken.svg`)
  await until(() => documentTabs().length === before + 1)
  const tab = expectDefined(activeTab.value)
  await attachCanvas(tab.store)
  tab.store.markCanvasReady()
  await until(() => documentTabs().length === before && failureNotices().length > 0)

  // The address was read, so the dialog closed; the open failed after, which a notice says.
  expect(dialogOpen()).toBe(false)
  expect(failureNotices()).toHaveLength(1)
})

test('a page opens in the window size the dialog chose, which it remembers', async () => {
  serve('text/html', '<main></main>')
  const opened = vi
    .spyOn(tabsModule, 'openFileInNewTab')
    .mockResolvedValue(expectDefined(activeTab.value).store)
  const dialog = await openDialog()
  pressMouse(button(dialog, 'Mobile'))
  await settleFully(expectDefined(mounted))
  dialog.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })
  )
  await settleFully(expectDefined(mounted))
  expect(dialogOpen()).toBe(false)

  await submit(await openDialog(), SITE)
  expect(opened).toHaveBeenCalledTimes(1)
  expect(opened.mock.calls[0]?.[1]?.webPage?.viewport).toEqual({ width: 390, height: 844 })

  const reopened = await openDialog()
  expect(button(reopened, 'Mobile').getAttribute('data-state')).toBe('on')
})

test('an address that holds a PDF says it cannot be opened yet', async () => {
  serve('application/pdf', '%PDF-1.7\n')
  const before = documentTabs().length
  const dialog = await openDialog()

  await submit(dialog, `${SITE}/report.pdf`)

  expectRefused(dialog, before)
})

test('the dialog asks for a web address', async () => {
  const fetched = serve('text/html', '<p>never</p>')
  const before = documentTabs().length
  const dialog = await openDialog()

  await submit(dialog, 'mailto:someone@example.com')

  // The field is marked for correction, and nothing was fetched or opened.
  expect(fieldLabelled<HTMLInputElement>('Address', dialog).getAttribute('aria-invalid')).toBe(
    'true'
  )
  expect(fetched).not.toHaveBeenCalled()
  expect(documentTabs()).toHaveLength(before)
})
