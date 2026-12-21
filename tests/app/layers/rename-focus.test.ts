import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { pressKey, typeIntoInput } from '#tests/helpers/components/interact'
import {
  clickLayer,
  dblclickLayer,
  layerRow,
  mountLayers,
  renameInput,
  settleLayers,
  sizeLayersViewport
} from '#tests/helpers/components/layers'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'

let restoreViewport: () => void
beforeAll(() => {
  installDom()
  restoreViewport = sizeLayersViewport()
})
afterAll(async () => {
  restoreViewport()
  await uninstallDom()
})

let panel: MountedComponent | undefined
let outside: HTMLButtonElement | undefined
afterEach(() => {
  outside?.remove()
  outside = undefined
  panel?.unmount()
  panel = undefined
})

/** The layer list beside a button that is not part of it. */
async function openLayers(names: string[]) {
  const mounted = await mountLayers()
  panel = mounted
  const { store } = mounted
  const ids = names.map(
    (name) => store.graph.createNode('RECTANGLE', store.state.currentPageId, { name }).id
  )
  outside = document.createElement('button')
  outside.textContent = 'Outside tree'
  document.body.append(outside)
  await settleLayers(mounted)
  const row = (id: string) => expectDefined(layerRow(mounted.root, id), 'row')
  return { panel: mounted, store, ids, row, outside }
}

test('renaming a layer in the tree commits it and keeps the layer selected after focus leaves the tree', async () => {
  const { panel, store, ids, row, outside } = await openLayers(['Header', 'Footer'])
  const [header] = ids
  const treeitem = () =>
    expectDefined(row(header).closest<HTMLElement>('[role=treeitem]'), 'tree item')

  await clickLayer(panel, row(header))
  await dblclickLayer(panel, row(header))
  const field = expectDefined(renameInput(panel.root), 'rename input')
  expect(document.activeElement).toBe(field)

  typeIntoInput(field, 'Renamed layer')
  pressKey(field, 'Enter')
  await settleLayers(panel)

  expect(renameInput(panel.root)).toBeUndefined()
  expect(store.graph.getNode(header)?.name).toBe('Renamed layer')
  expect(row(header).textContent).toContain('Renamed layer')
  expect(row(header).hasAttribute('data-selected')).toBe(true)

  // Focus goes back to the row, then to a control outside the tree: the layer stays selected.
  treeitem().focus()
  await settleLayers(panel)
  expect(document.activeElement).toBe(treeitem())
  outside.focus()
  await settleLayers(panel)
  expect(document.activeElement).toBe(outside)
  expect([...store.state.selectedIds]).toEqual([header])
  expect(row(header).hasAttribute('data-selected')).toBe(true)
})
