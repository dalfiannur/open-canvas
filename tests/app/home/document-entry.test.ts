import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h, withDirectives, type Directive } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import DocumentEntry from '@/components/home/document/DocumentEntry.vue'

import { pressMouse, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { popupEntry } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** A 16×9 PNG, so an entry shows a preview without a server. */
const PREVIEW_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAFElEQVR4nGNITvtIEmIY1TAoNAAA5CT4oTrOkfMAAAAASUVORK5CYII='

/** What a parent's directive does to the element it is put on, as Home's preview directives do. */
const markRequested: Directive<HTMLElement> = {
  mounted(element) {
    element.dataset.previewRequested = 'true'
  }
}

/** An entry whose parent puts a directive on it and hears what its menu deletes. */
interface EntryProps {
  menu?: { actions: string; delete: string }
  previewURL?: string
  view?: 'grid' | 'list'
}

async function openEntry(props: EntryProps) {
  const deleted: string[] = []
  const Parent = defineComponent({
    setup() {
      return () =>
        withDirectives(
          h(DocumentEntry, {
            name: 'Design system',
            metadata: 'Sep 7, 2026',
            ...props,
            onDelete: () => deleted.push('Design system')
          }),
          [[markRequested]]
        )
    }
  })
  mounted = await mountInStore(Parent)
  const page = mounted
  await settleFully(page)
  const entry = expectDefined(
    mounted.root.querySelector<HTMLElement>('[data-slot=document-entry]'),
    'entry'
  )
  return { entry, deleted, settle: () => settleFully(page) }
}

const menu = { actions: 'Actions for Design system', delete: 'Delete' }

test('an entry takes its parent’s directives on its own element and shows its preview', async () => {
  const { entry } = await openEntry({ menu, previewURL: PREVIEW_URL })

  // A root that is a fragment, as under a context menu, would leave the directive nowhere to land.
  expect(entry.parentElement === mounted?.root).toBe(true)
  expect(entry.dataset.previewRequested).toBe('true')
  const image = expectDefined(entry.querySelector('[data-slot=preview] img'), 'preview image')
  expect(image.getAttribute('src')).toBe(PREVIEW_URL)
})

test('an entry with no preview shows no image', async () => {
  const { entry } = await openEntry({ menu })

  expect(entry.querySelector('[data-slot=preview]')).not.toBeNull()
  expect(entry.querySelector('[data-slot=preview] img')).toBeNull()
})

test('right-clicking the entry’s open button opens its menu, whose Delete tells the parent', async () => {
  const { entry, deleted, settle } = await openEntry({ menu, previewURL: PREVIEW_URL })

  expectDefined(entry.querySelector('[data-slot=trigger]'), 'trigger').dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
  )
  await settle()
  pressMouse(popupEntry('menuitem', 'Delete'))
  await settle()

  expect(deleted).toHaveLength(1)
})

test('a right-click on the row outside every control opens a list entry’s menu', async () => {
  const { entry, deleted, settle } = await openEntry({ menu, view: 'list' })

  // The gap right of the ⋯ button belongs to no control, only to the row that holds them.
  const row = expectDefined(entry.querySelector('[data-slot=surface]'), 'row')
  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
  await settle()
  pressMouse(popupEntry('menuitem', 'Delete'))
  await settle()

  expect(deleted).toHaveLength(1)
})

test('an entry without a menu opens none on a right-click', async () => {
  const { entry, deleted, settle } = await openEntry({})

  expectDefined(entry.querySelector('[data-slot=surface]'), 'row').dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
  )
  await settle()

  expect(document.querySelector('[role=menu]')).toBeNull()
  expect(deleted).toHaveLength(0)
})
