import { defineComponent, h } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { setActiveEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { libraryManagerOpen, libraryManagerSection } from '@/app/libraries/manager'
import AssetsPanel from '@/components/assets-panel/AssetsPanel.vue'
import DesignPanel from '@/components/DesignPanel.vue'
import LibraryBrowserDialog from '@/components/libraries/browser/LibraryBrowserDialog.vue'
import LibraryManagerDialog from '@/components/libraries/LibraryManagerDialog.vue'
import PublishLibraryDialog from '@/components/libraries/PublishLibraryDialog.vue'
import LibraryUpdateReviewDialog from '@/components/libraries/review/LibraryUpdateReviewDialog.vue'
import LibraryStatusBanner from '@/components/library-status/LibraryStatusBanner.vue'

import { buttonMatching, fillInput } from '#tests/helpers/components/authoring'
import { pressMouse, wait } from '#tests/helpers/components/interact'
import { installDom, mountInStore, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import type { LibraryDisk } from '#tests/helpers/libraries/disk'
import { loadCanvasResources } from '#tests/helpers/libraries/pixels'

/** The panels and dialogs a document's libraries live in, as the editor's layout composes them. */
const LibraryChrome = defineComponent({
  setup() {
    return () =>
      h('div', [
        h(LibraryStatusBanner),
        h(DesignPanel),
        h(AssetsPanel),
        h(LibraryManagerDialog, {
          modelValue: libraryManagerOpen.value,
          'onUpdate:modelValue': (open: boolean) => {
            libraryManagerOpen.value = open
          },
          initialSection: libraryManagerSection.value
        }),
        h(LibraryBrowserDialog),
        h(PublishLibraryDialog),
        h(LibraryUpdateReviewDialog)
      ])
  }
})

/** Mounts the library panels over `store`, which comes to the front as a tab does. */
export async function mountLibraryChrome(store: EditorStore): Promise<MountedComponent> {
  setActiveEditorStore(store)
  return mountInStore(LibraryChrome, {}, store)
}

/** The element a test ID marks, in the panel or in the page's popups; `data-test-id` is the app's. */
export function byTestId(id: string, root: ParentNode = document): HTMLElement {
  const found = root.querySelector<HTMLElement>(`[data-test-id=${JSON.stringify(id)}]`)
  if (!found) throw new Error(`No element with test ID "${id}"`)
  return found
}

/** Every element a test ID marks, in order. */
export function allByTestId(id: string, root: ParentNode = document): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`[data-test-id=${JSON.stringify(id)}]`)]
}

/**
 * Lets the page run until `ready` holds, as a person waits for a dialog to fill in: a library read
 * is a chain of promises and timers, not one tick. Fails with `what` once `timeout` passes.
 */
export async function until(
  panel: Pick<MountedComponent, 'settle'>,
  ready: () => boolean,
  what: string,
  timeout = 15_000
): Promise<void> {
  const deadline = Date.now() + timeout
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`)
    await wait(10)
    await panel.settle()
  }
}

/** The field a `<label>` whose text is `text` wraps, as Playwright's `getByLabel` finds it. */
export function labelledField(
  root: ParentNode,
  text: string
): HTMLInputElement | HTMLTextAreaElement {
  const label = [...root.querySelectorAll('label')].find(
    (element) => element.firstChild?.textContent?.trim() === text
  )
  const field = label?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input,textarea')
  if (!field) throw new Error(`No field labelled "${text}"`)
  return field
}

/** The open dialog whose heading is `heading`. */
export function dialogTitled(heading: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role=dialog]')].find((dialog) =>
    [...dialog.querySelectorAll('h2')].some((element) => element.textContent?.trim() === heading)
  )
}

/** The list row of the library named `name` in Manage libraries: the name's paragraph two levels up. */
export function libraryRow(manager: ParentNode, name: string): HTMLElement {
  const paragraph = [...manager.querySelectorAll('p')].find(
    (element) => element.textContent?.trim() === name
  )
  const row = paragraph?.parentElement?.parentElement
  if (!row) throw new Error(`No library row for "${name}"`)
  return row
}

/** Opens Manage libraries from the Assets panel's button, once its first read is shown. */
export async function openManager(panel: MountedComponent): Promise<HTMLElement> {
  // Named for the updates it offers to review while the document has some.
  buttonMatching(panel.root, /^(Manage libraries|Review library updates)$/).click()
  await until(
    panel,
    () => document.querySelector('[data-test-id="asset-libraries-dialog"]') !== null,
    'Manage libraries'
  )
  return byTestId('asset-libraries-dialog')
}

/** Opens Publish library from Manage libraries, once it has read the document's changes. */
export async function openPublishDialog(panel: MountedComponent): Promise<HTMLElement> {
  const manager = await openManager(panel)
  button(manager, 'Publish library').click()
  await until(panel, () => dialogTitled('Publish library') !== undefined, 'Publish library')
  const publish = expectDefined(dialogTitled('Publish library'), 'Publish library dialog')
  await until(panel, () => !publish.textContent?.includes('Loading'), 'the changes to load')
  return publish
}

/** Publishes the document as a library from Manage libraries, and leaves the dialogs closed. */
export async function publishLibrary(
  panel: MountedComponent,
  id: string,
  name: string
): Promise<void> {
  const publish = await openPublishDialog(panel)
  await fillInput(panel, labelledField(publish, 'Library ID'), id)
  await fillInput(panel, labelledField(publish, 'Library name'), name)
  await until(panel, () => !button(publish, 'Publish library').disabled, 'a publishable change')
  button(publish, 'Publish library').click()
  await until(panel, () => dialogTitled('Publish library') === undefined, 'the publish to end')
}

/** Shows the Assets panel as a list, as its List view toggle does. */
export async function showAssetList(panel: MountedComponent): Promise<void> {
  const toggle = [
    ...byTestId('assets-view-toggle', panel.root).querySelectorAll<HTMLElement>(
      'button, [role=radio]'
    )
  ].find(
    (element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === 'List view'
  )
  if (!toggle) throw new Error('No List view toggle')
  pressMouse(toggle)
  await panel.settle()
}

/** The Assets panel's row for the component named `name`, in list view. */
export function assetRow(panel: MountedComponent, name: string): HTMLElement {
  const found = allByTestId('asset-item', panel.root).find(
    (element) => byTestId('asset-name', element).textContent?.trim() === name
  )
  if (!found) throw new Error(`No asset named "${name}"`)
  return found
}

/** Inserts the component named `name` from the Assets panel's list, once its library is read. */
export async function insertAsset(panel: MountedComponent, name: string): Promise<void> {
  await until(
    panel,
    () => allByTestId('asset-item', panel.root).some((item) => item.textContent?.includes(name)),
    `the asset ${name}`
  )
  const instances = () =>
    [...panel.store.graph.getAllNodes()].filter((node) => node.type === 'INSTANCE').length
  const before = instances()
  byTestId('asset-insert', assetRow(panel, name)).click()
  await until(panel, () => instances() > before, 'the instance to be placed')
}

/** Turns on the library named `name` in Manage libraries, leaving the dialog open. */
export async function enableLibrary(panel: MountedComponent, name: string) {
  const manager = await openManager(panel)
  await until(
    panel,
    () => [...manager.querySelectorAll('p')].some((p) => p.textContent?.trim() === name),
    `the library ${name}`
  )
  const row = libraryRow(manager, name)
  button(row, 'Enable library').click()
  await until(
    panel,
    () => row.textContent?.includes('Disable library') === true,
    'the library to be enabled'
  )
  return { manager, row }
}

/**
 * Publishes the document of `store` as `libraryId`, saved as `path` on `disk`, from its own tab's
 * Manage libraries; the tab is closed after.
 */
export async function publishLibraryFile(
  disk: LibraryDisk,
  store: EditorStore,
  path: string,
  libraryId: string,
  name: string
): Promise<void> {
  await disk.saveAs(store, path)
  const panel = await mountLibraryChrome(store)
  try {
    await publishLibrary(panel, libraryId, name)
  } finally {
    panel.unmount()
  }
}

/**
 * Installs the test window for the library panels. CanvasKit and the font loader read `window` to
 * tell a browser from Node, so both load first: publishing and drawing components use them.
 */
export async function installLibraryDom(): Promise<void> {
  await loadCanvasResources()
  installDom()
}
