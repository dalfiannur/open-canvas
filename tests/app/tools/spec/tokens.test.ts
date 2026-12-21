import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'
import VariablesDialog from '@/components/variables/VariablesDialog.vue'

import { maybeProperty } from '#tests/helpers/components/design-panel'
import { pressMouse, settleFully } from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  blockPoint,
  installSpecDom,
  lastSpec,
  openSpecCanvas,
  placeSpec,
  untilMarkdown
} from '#tests/helpers/components/spec-blocks'
import { closeToolCanvases } from '#tests/helpers/components/tool-canvas'
import { need, sizeTokensPanel } from '#tests/helpers/components/variables'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

let unsize: (() => void) | undefined
beforeAll(async () => {
  await installSpecDom()
  unsize = sizeTokensPanel()
})
afterAll(async () => {
  unsize?.()
  await uninstallDom()
})

const mounted: MountedComponent[] = []
afterEach(() => {
  for (const panel of mounted.splice(0)) panel.unmount()
  closeToolCanvases()
})

/** A colour variable named `name` in a collection named `collection`; its ID. */
function addColorVariable(
  store: EditorStore,
  collection: string,
  name: string,
  color: { r: number; g: number; b: number }
): string {
  const owner =
    store.graph.getLiveCollections().find((item) => item.name === collection) ??
    store.graph.createCollection(collection)
  return store.graph.createVariable(name, 'COLOR', owner.id, { ...color, a: 1 }).id
}

/** Edits a colour variable's value in its collection's default mode, as the dialog does. */
function setColorVariable(
  store: EditorStore,
  id: string,
  color: { r: number; g: number; b: number }
) {
  const variable = expectDefined(store.graph.variables.get(id), 'variable')
  const collection = expectDefined(
    store.graph.variableCollections.get(variable.collectionId),
    'collection'
  )
  store.updateVariableValue(id, collection.defaultModeId, { ...color, a: 1 })
}

test('a token shows its variable live, and the Spec section opens the variable', async () => {
  const store = createEditorStore()
  await attachCanvas(store)
  const primary = addColorVariable(store, 'Colors', 'color/primary', { r: 0.2, g: 0.4, b: 1 })
  const placed = await placeSpec(store, '# Brand\n\nPrimary is :token{name="color/primary"}.\n')
  const body = () => lastSpec(store).blocks[1]?.text
  const panel = await mountInStore(DesignPanel, {}, store)
  mounted.push(panel)
  expect(body()).toBe('Primary is ●\u2009#3366FF.')

  setColorVariable(store, primary, { r: 1, g: 0, b: 0 })
  await until(
    panel,
    () => body() === 'Primary is ●\u2009#FF0000.',
    'the token to follow the variable'
  )
  expect(lastSpec(store).markdown).toBe('# Brand\n\nPrimary is :token{name="color/primary"}.\n')
  // The value is derived: undo has nothing of its own to take back.
  store.undo.undo()
  await until(panel, () => body() === 'Primary is ●\u2009#3366FF.', 'the token to follow the undo')

  store.select([placed.id])
  await settleFully(panel)
  const row = expectDefined(maybeProperty(panel.root, 'spec-token'), 'token row')
  expect(row.textContent).toContain('color/primary')
  const dialog = await mountInStore(VariablesDialog, {}, store)
  mounted.push(dialog)
  pressMouse(expectDefined(maybeProperty(row, 'spec-open-variable'), 'open variable button'))
  await settleFully(dialog)

  expect(store.state.variablesOpen).toBe(true)
  expect(need('variables-dialog')).toBeDefined()
  const selected = need('variables-dialog').querySelector('[role=option][aria-selected=true]')
  expect(selected?.textContent).toContain('--color-primary')
})

test('/ inserts a token or a table of a collection, and a table follows its variables', async () => {
  const { store, canvas } = await openSpecCanvas()
  const primary = addColorVariable(store, 'Palette', 'color/accent', { r: 0.2, g: 0.4, b: 1 })
  const placed = await placeSpec(store, '# Brand\n\nUse\n')
  const at = blockPoint(store, placed.id, 1)
  canvas.clickAt(at.x, at.y)
  canvas.dblclickAt(at.x, at.y)
  await until(canvas, () => store.state.editingTextId !== null, 'the paragraph to open')
  await canvas.pressText('End')
  const menu = () => document.querySelector<HTMLElement>('[data-test-id=spec-insert-menu]')
  const option = (name: string) =>
    [...(menu()?.querySelectorAll<HTMLElement>('[role=option]') ?? [])].find(
      (element) => element.textContent?.trim() === name
    )

  // A `/` opens the menu at the start of a word.
  await canvas.type(' /accent')
  await until(canvas, () => option('color/accent') !== undefined, 'the menu to list the token')
  expect(option('color/accent')?.hasAttribute('data-highlighted')).toBe(true)
  await canvas.pressText('Enter')
  await until(
    canvas,
    () => lastSpec(store).blocks[1]?.text.includes('●') === true,
    'the token to be inserted'
  )
  await canvas.type(' now')
  await canvas.pressText('Enter')
  await until(canvas, () => lastSpec(store).blocks.length === 3, 'the block to start')
  await canvas.type('/palette')
  await until(canvas, () => option('Palette') !== undefined, 'the menu to list the table')
  const table = expectDefined(option('Palette'), 'Palette option')
  table.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
  table.click()
  await until(
    canvas,
    () => lastSpec(store).blocks.some((block) => block.kind === 'tokens'),
    'the table'
  )
  await canvas.pressText('Escape')
  await untilMarkdown(
    canvas,
    store,
    '# Brand\n\nUse :token{name="color/accent"} now\n\n::tokens{collection="Palette"}\n::\n'
  )

  /** The table's rows of cell texts. */
  const cells = () => {
    const frame = store.graph.getChildren(placed.id).find((layer) => layer.type === 'FRAME')
    if (!frame) return []
    return store.graph
      .getChildren(frame.id)
      .map((row) =>
        store.graph
          .getChildren(row.id)
          .map(
            (cell) => store.graph.getChildren(cell.id).find((layer) => layer.type === 'TEXT')?.text
          )
      )
  }
  await until(canvas, () => cells().length === 2, 'the table rows')
  expect(cells()).toEqual([
    ['Palette', 'Mode 1'],
    ['color/accent', '#3366FF']
  ])
  setColorVariable(store, primary, { r: 0, g: 0, b: 0 })
  await until(canvas, () => cells()[1]?.[1] === '#000000', 'the table to follow the variable')
})
