import { afterAll, afterEach, beforeAll, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'
import * as v from 'valibot'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { libraryManagerOpen } from '@/app/libraries/manager'
import { toast } from '@/app/shell/ui'

import { pressEscape } from '#tests/helpers/components/authoring'
import { chooseOption } from '#tests/helpers/components/interact'
import {
  dialogTitled,
  enableLibrary,
  insertAsset,
  publishLibraryFile,
  showAssetList,
  labelledField,
  installLibraryDom,
  mountLibraryChrome,
  openPublishDialog,
  publishLibrary,
  until
} from '#tests/helpers/components/libraries'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button, comboboxNamed, section } from '#tests/helpers/components/query'
import { mockLibraryDisk } from '#tests/helpers/libraries/disk'
import { clearToasts } from '#tests/helpers/toasts'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

const publicationSchema = v.pipe(v.string(), v.parseJson(), v.object({ revisionId: v.string() }))

const mounts: MountedComponent[] = []
afterEach(() => {
  for (const mount of mounts.splice(0)) {
    mount.unmount()
    mount.store.dispose()
  }
  libraryManagerOpen.value = false
  vi.restoreAllMocks()
  clearToasts()
})

async function mount(store: EditorStore) {
  const panel = await mountLibraryChrome(store)
  mounts.push(panel)
  return panel
}

/** The publication the document's root records of its source library, as its plugin data holds it. */
function recordedPublication(store: EditorStore): string | null {
  const root = store.graph.getNode(store.graph.rootId)
  return root?.pluginData.find((entry) => entry.key === 'sourceLibraryPublication')?.value ?? null
}

function revisionOf(store: EditorStore): string {
  return v.parse(publicationSchema, expectDefined(recordedPublication(store), 'publication'))
    .revisionId
}

test('preserves source publication identity across FIG save and reopen', async () => {
  const disk = mockLibraryDisk()
  const source = createEditorStore()
  const componentId = source.graph.createNode('COMPONENT', source.state.currentPageId, {
    name: 'Source button',
    componentKey: 'source-button',
    width: 80,
    height: 32
  }).id
  const panel = await mount(source)

  await publishLibrary(panel, 'source-lifecycle', 'Source lifecycle')
  const firstRevision = revisionOf(source)
  expect(firstRevision).toBeTruthy()

  // Saved as a FIG file and opened again, as a file opened to edit, which writes back.
  await initCodec()
  const saved = await exportFigFile(source.graph)
  expect(saved.length).toBeGreaterThan(0)
  panel.unmount()
  const reopened = createEditorStore(await parseFigFile(saved.slice().buffer))
  await disk.saveAs(reopened, '/disk/source.fig')
  expect(recordedPublication(reopened)).toContain('source-lifecycle')
  const reopenedPanel = await mount(reopened)

  const publish = await openPublishDialog(reopenedPanel)
  expect(labelledField(publish, 'Library ID').value).toBe('source-lifecycle')
  expect(labelledField(publish, 'Library ID').disabled).toBe(true)
  expect(publish.textContent).toContain('No asset changes')
  await pressEscape(reopenedPanel)
  await pressEscape(reopenedPanel)

  const component = expectDefined(
    [...reopened.graph.getAllNodes()].find(
      (node) => node.source.id === componentId || node.componentKey === 'source-button'
    ),
    'reopened source component'
  )
  reopened.graph.updateNode(component.id, { width: 144, name: 'Source button updated' })
  const changed = await openPublishDialog(reopenedPanel)
  const checkbox = expectDefined(
    changed.querySelector('[role=checkbox][aria-label="Source button updated"]'),
    'changed asset'
  )
  expect(checkbox.getAttribute('aria-checked')).toBe('true')
  expect(changed.textContent).toContain('Modified')
  button(changed, 'Publish library').click()
  await until(
    reopenedPanel,
    () => dialogTitled('Publish library') === undefined,
    'the publish to end'
  )

  const secondRevision = revisionOf(reopened)
  expect(secondRevision).toBeTruthy()
  expect(secondRevision).not.toBe(firstRevision)
})

test('publishes, consumes, saves, and reopens a multidimensional library instance offline', async () => {
  const disk = mockLibraryDisk()
  const library = createEditorStore()
  const set = library.graph.createNode('COMPONENT_SET', library.state.currentPageId, {
    name: 'Button',
    componentPropertyDefinitions: [
      {
        id: 'size',
        name: 'Size',
        type: 'VARIANT',
        defaultValue: 'Small',
        variantOptions: ['Small', 'Large']
      },
      {
        id: 'tone',
        name: 'Tone',
        type: 'VARIANT',
        defaultValue: 'Neutral',
        variantOptions: ['Neutral', 'Brand']
      }
    ]
  })
  for (const [index, [size, tone]] of [
    ['Small', 'Neutral'],
    ['Small', 'Brand'],
    ['Large', 'Neutral'],
    ['Large', 'Brand']
  ].entries()) {
    const component = library.graph.createNode('COMPONENT', set.id, {
      name: `Size=${size}, Tone=${tone}`,
      x: (index % 2) * 160,
      y: Math.floor(index / 2) * 80,
      width: size === 'Large' ? 144 : 96,
      height: size === 'Large' ? 48 : 32,
      componentPropertyValues: { Size: size, Tone: tone }
    })
    library.graph.createNode('TEXT', component.id, {
      name: 'Label',
      text: `${size} ${tone}`,
      width: 90,
      height: 20
    })
  }
  // The library lives in its file, which the next tab finds it by.
  await publishLibraryFile(
    disk,
    library,
    '/disk/e2e-design-system.fig',
    'e2e-design-system',
    'E2E design system'
  )

  const panel = await mount(createEditorStore())
  const { row } = await enableLibrary(panel, 'E2E design system')
  button(row, 'Prefer this library').click()
  await panel.settle()
  await pressEscape(panel)

  await showAssetList(panel)
  await insertAsset(panel, 'Button')
  const variants = section(panel.root, 'Variants')
  await chooseOption(panel, comboboxNamed(variants, 'Size'), 'Large')
  await chooseOption(panel, comboboxNamed(variants, 'Tone'), 'Brand')

  await initCodec()
  const saved = await exportFigFile(panel.store.graph)
  expect(saved.length).toBeGreaterThan(0)
  panel.unmount()
  // Offline: the library's file can no longer be read.
  disk.files.clear()
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  const reopened = createEditorStore(await parseFigFile(saved.slice().buffer))
  await mount(reopened)

  const instance = expectDefined(
    [...reopened.graph.getAllNodes()].find((node) => node.type === 'INSTANCE'),
    'instance'
  )
  const component = expectDefined(
    instance.componentId ? reopened.graph.getNode(instance.componentId) : null,
    'component'
  )
  expect(component.componentPropertyValues).toEqual({ Size: 'Large', Tone: 'Brand' })
  const definitions = [...reopened.graph.getAllNodes()].filter((node) => node.librarySource)
  expect(definitions.map((node) => node.librarySource?.identity.libraryId)).toContain(
    'e2e-design-system'
  )
  expect(toast.toasts.value.map((entry) => entry.message).join(' ')).not.toMatch(
    /send was called before connect/i
  )
})
