import { expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import { fillInput } from '#tests/helpers/components/authoring'
import { chooseOption, openPopup, pressKey, settleFully } from '#tests/helpers/components/interact'
import type { MountedComponent } from '#tests/helpers/components/mount'
import { button, comboboxNamed } from '#tests/helpers/components/query'
import {
  allById,
  byId,
  clickRow,
  fieldNamed,
  inspectorName,
  need,
  rowTexts,
  settleSwap,
  storeWithColor,
  typeAndCommit,
  useVariablesDialog,
  variableRow,
  variableRows
} from '#tests/helpers/components/variables'
import { variablesAddTestId } from '#tests/helpers/test-ids'

const open = useVariablesDialog()

function searchInput() {
  return need('variables-search-input') as HTMLInputElement
}

async function addVariable(panel: MountedComponent, type: string) {
  await openPopup(panel, need('variables-add-variable'))
  pressKey(need(variablesAddTestId(type)), 'Enter')
  await settleSwap(panel)
}

test('an empty variables dialog offers to create a collection', async () => {
  const panel = await open(createEditorStore())
  const dialog = need('variables-dialog')
  expect(dialog.textContent).toContain('No variable collections')
  expect(button(dialog, 'Create collection')).toBeDefined()

  pressKey(dialog, 'Escape')
  await settleFully(panel)
  expect(panel.store.state.variablesOpen).toBe(false)
  expect(byId('variables-dialog')).toBeNull()
})

test('the variables dialog opens on the token list, collection and stylesheet', async () => {
  await open()
  expect(variableRows()).toHaveLength(1)
  expect(need('collection-inspector').textContent).toContain('Default')
  expect(need('token-output').textContent).toContain('--color-primary-color: #FF0000')
})

test('search filters variable rows', async () => {
  const { store, collection } = storeWithColor()
  store.graph.createVariable('beta-spacing', 'FLOAT', collection.id, 8)
  const panel = await open(store)
  expect(variableRows()).toHaveLength(2)

  await fillInput(panel, searchInput(), 'primary')
  await settleSwap(panel)
  expect(rowTexts()).toEqual([expect.stringContaining('primary-color')])
})

test('the add variable menu creates number, text and boolean variables', async () => {
  const panel = await open()
  await openPopup(panel, need('variables-add-variable'))
  const hint = need(variablesAddTestId('FLOAT')).textContent
  expect(hint).toContain('Sizes, spacing, opacity')
  pressKey(need(variablesAddTestId('FLOAT')), 'Escape')
  await settleFully(panel)
  // Closing the menu leaves the dialog open and adds nothing.
  expect(byId(variablesAddTestId('FLOAT'))).toBeNull()
  expect(byId('variables-dialog')).not.toBeNull()
  expect(variableRows()).toHaveLength(1)

  await addVariable(panel, 'FLOAT')
  expect(variableRows().filter((row) => row.textContent?.includes('New number'))).toHaveLength(1)
  await addVariable(panel, 'STRING')
  expect(variableRows().filter((row) => row.textContent?.includes('New text'))).toHaveLength(1)
  await addVariable(panel, 'BOOLEAN')
  expect(variableRows().filter((row) => row.textContent?.includes('New boolean'))).toHaveLength(1)
  const types = [...panel.store.graph.variables.values()].map((variable) => variable.type)
  expect(types.sort()).toEqual(['BOOLEAN', 'COLOR', 'FLOAT', 'STRING'])
})

test('selecting a variable edits it in the inspector', async () => {
  const panel = await open()
  await clickRow(panel, variableRow('primary-color'))
  expect(inspectorName().value).toBe('primary-color')

  await typeAndCommit(panel, inspectorName(), 'brand-color')
  expect(variableRows().filter((row) => row.textContent?.includes('brand-color'))).toHaveLength(1)
  expect([...panel.store.graph.variables.values()].map((variable) => variable.name)).toEqual([
    'brand-color'
  ])
})

test('deleting a variable removes its row and returns to the collection inspector', async () => {
  const panel = await open()
  await addVariable(panel, 'BOOLEAN')
  await clickRow(panel, variableRow('New boolean'))
  expect(inspectorName().value).toBe('New boolean')
  need('variables-delete-variable').click()
  await settleSwap(panel)

  expect(variableRows().filter((row) => row.textContent?.includes('New boolean'))).toHaveLength(0)
  expect(variableRows()).toHaveLength(1)
  expect(byId('collection-inspector')).not.toBeNull()
})

test('a new mode is switched manually until a condition is picked', async () => {
  const panel = await open()
  need('variables-add-mode').click()
  await settleSwap(panel)

  const modes = allById('variables-mode')
  expect(modes).toHaveLength(2)
  const added = () => allById('variables-mode')[1]
  const css = () => added()?.querySelector('[data-test-id=variables-mode-css]')?.textContent
  expect(css()).toBe('[data-test-collection="mode-2"]')
  expect(need('token-list').textContent).toContain('Mode 2[data-test-collection="mode-2"]')

  const condition = comboboxNamed(document, 'Mode 2: Applies when')
  await chooseOption(panel, condition, 'Screen is narrower than')
  expect(css()).toBe('@media (max-width: 640px)')
  await typeAndCommit(panel, fieldNamed(document, 'Mode 2: Width'), '480')
  expect(css()).toBe('@media (max-width: 480px)')
  expect(need('token-list').textContent).toContain('Mode 2Screen is narrower than 480px')
})

test('manual modes switch by the attribute the collection names', async () => {
  const panel = await open()
  need('variables-add-mode').click()
  await settleSwap(panel)
  const css = () =>
    allById('variables-mode').at(-1)?.querySelector('[data-test-id=variables-mode-css]')
  expect(css()?.textContent).toBe('[data-test-collection="mode-2"]')

  const attribute = () => need('variables-mode-attribute') as HTMLInputElement
  await fillInput(panel, attribute(), 'data scheme')
  expect(attribute().getAttribute('aria-invalid')).toBe('true')
  attribute().dispatchEvent(new Event('change', { bubbles: true }))
  pressKey(attribute(), 'Enter')
  await settleSwap(panel)
  // A refused attribute keeps the focus, so it can be corrected.
  expect(document.activeElement).toBe(attribute())
  expect(css()?.textContent).toBe('[data-test-collection="mode-2"]')

  await typeAndCommit(panel, attribute(), 'data-scheme')
  expect(css()?.textContent).toBe('[data-scheme="mode-2"]')
  expect(attribute().getAttribute('aria-invalid')).not.toBe('true')
})
