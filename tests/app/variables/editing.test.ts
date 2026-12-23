import { expect, test } from 'bun:test'

import { closeTab } from '@/app/tabs'

import { fillInput } from '#tests/helpers/components/authoring'
import { modKey } from '#tests/helpers/components/canvas-input'
import { pickers } from '#tests/helpers/components/color-picker'
import { openPopup, pressKey, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { button, dialogNamed, optionMatching } from '#tests/helpers/components/query'
import {
  allById,
  byId,
  clickRow,
  inspectorName,
  modUndo,
  need,
  rowTexts,
  settleSwap,
  storeWithColor,
  typeAndCommit,
  useVariablesDialog,
  variableRow,
  variableRows
} from '#tests/helpers/components/variables'
import {
  closeMenus,
  menuEntry,
  mountMenuBar,
  openDocumentTab,
  openMenuBarMenu
} from '#tests/helpers/components/view-menu'

const open = useVariablesDialog()

const pressUndo = modUndo

test('a color swatch opens the color picker', async () => {
  const panel = await open()
  await clickRow(panel, variableRow('primary-color'))
  const swatch = button(need('token-inspector'), 'Edit color')
  expect(pickers()).toHaveLength(0)
  pressMouse(swatch)
  await settleFully(panel)
  expect(pickers()).toHaveLength(1)
})

test('the View menu opens the variables dialog', async () => {
  const store = storeWithColor().store
  const tabId = openDocumentTab(store)
  const menu = await mountMenuBar(store)
  try {
    expect(store.state.variablesOpen).toBe(false)
    await openMenuBarMenu(menu, 'View')
    pressMouse(menuEntry('menuitem', 'Variables…'))
    await settleFully(menu)
    expect(store.state.variablesOpen).toBe(true)
  } finally {
    await closeMenus(menu)
    menu.unmount()
    void closeTab(tabId, 'discard')
  }
})

test('a value points at another variable and detaches to what it showed', async () => {
  const { store, collection } = storeWithColor()
  store.graph.createVariable('brand-color', 'COLOR', collection.id, { r: 0, g: 0, b: 1, a: 1 })
  const panel = await open(store)
  await clickRow(panel, variableRow('primary-color'))
  expect(inspectorName().value).toBe('primary-color')

  const picker = () => button(need('token-inspector'), 'Use a variable')
  await openPopup(panel, picker())
  const list = dialogNamed('Use a variable')
  if (!list) throw new Error('The variable picker did not open')
  pressMouse(optionMatching(list, /brand-color/))
  await settleSwap(panel)
  expect(variableRow('primary-color').textContent).toContain('brand-color')

  // Detach sits in the same picker, as in the Properties panel.
  await openPopup(panel, picker())
  pressMouse(button(document, 'Detach variable'))
  await settleSwap(panel)
  expect(variableRow('primary-color').textContent).toContain('#0000FF')
  expect(variableRow('primary-color').textContent).not.toContain('brand-color')
})

test('a name is edited in place and a CSS name CSS cannot use is refused', async () => {
  const panel = await open()
  await clickRow(panel, variableRow('primary-color'))
  const name = variableRow('primary-color').querySelector('.truncate')
  if (!name) throw new Error('The row shows no name')
  name.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
  await settleFully(panel)
  const cell = need('variables-cell-input') as HTMLInputElement
  await fillInput(panel, cell, 'Accent')
  pressKey(cell, 'Enter')
  await settleSwap(panel)
  expect(variableRows().filter((row) => row.textContent?.includes('Accent'))).toHaveLength(1)

  expect(inspectorName().value).toBe('Accent')
  const cssName = need('variables-css-name') as HTMLInputElement
  await fillInput(panel, cssName, 'not valid')
  expect(cssName.getAttribute('aria-invalid')).toBe('true')
  cssName.dispatchEvent(new Event('change', { bubbles: true }))
  pressKey(cssName, 'Enter')
  await settleSwap(panel)
  expect(need('token-output').textContent).not.toContain('not valid')
  // A refused name keeps the focus, so it can be corrected.
  expect(document.activeElement).toBe(cssName)

  // A pasted `var(--…)` is read as the name inside it.
  await typeAndCommit(panel, cssName, 'var(--accent-color)')
  expect(need('token-output').textContent).toContain('--accent-color:')
})

test('several tokens are duplicated, grouped, and deleted together', async () => {
  const { store, collection } = storeWithColor()
  store.graph.createVariable('brand-color', 'COLOR', collection.id, { r: 0, g: 0, b: 1, a: 1 })
  const panel = await open(store)
  const before = variableRows().length
  await clickRow(panel, variableRow('primary-color'))
  await clickRow(
    panel,
    variableRow('brand-color'),
    modKey() === 'Meta' ? { metaKey: true } : { ctrlKey: true }
  )
  expect(need('token-bulk-inspector').textContent).toContain('2 variables selected')

  variableRow('primary-color').dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
  )
  await settleFully(panel)
  pressMouse(need('variables-duplicate'))
  await settleSwap(panel)
  expect(variableRows()).toHaveLength(before + 2)

  await typeAndCommit(panel, need('variables-group-name') as HTMLInputElement, 'Copies')
  const group = () =>
    allById('variables-group').find((entry) => entry.textContent?.includes('Copies'))
  expect(group()?.textContent).toContain('2')

  pressMouse(group() ?? document.body)
  await settleSwap(panel)
  expect(variableRows()).toHaveLength(2)
  await clickRow(panel, variableRows()[0] ?? document.body)
  await clickRow(panel, variableRows()[1] ?? document.body, { shiftKey: true })
  pressKey(need('token-list').querySelector('[role=listbox]') ?? need('token-list'), 'Delete')
  await settleSwap(panel)
  expect(group()).toBeUndefined()
  expect(variableRows()).toHaveLength(before)
})

test('undo and redo reach the document from inside the dialog', async () => {
  const { store, collection } = storeWithColor()
  store.graph.createVariable('beta-spacing', 'FLOAT', collection.id, 8)
  const panel = await open(store)
  await clickRow(panel, variableRow('beta-spacing'))
  await typeAndCommit(panel, inspectorName(), 'gap-spacing')
  // Enter commits and hands the keyboard back to the list, on the selected row.
  expect(document.activeElement).toBe(variableRow('gap-spacing'))

  expect(pressUndo(variableRow('gap-spacing'))).toBe(true)
  await settleSwap(panel)
  expect(variableRows().filter((row) => row.textContent?.includes('beta-spacing'))).toHaveLength(1)
  expect(pressUndo(variableRow('beta-spacing'), true)).toBe(true)
  await settleSwap(panel)
  expect(variableRows().filter((row) => row.textContent?.includes('gap-spacing'))).toHaveLength(1)

  const names = rowTexts()
  await clickRow(panel, variableRow('gap-spacing'))
  pressKey(variableRow('gap-spacing'), 'Delete')
  await settleSwap(panel)
  expect(variableRows().filter((row) => row.textContent?.includes('gap-spacing'))).toHaveLength(0)
  pressUndo(variableRows()[0] ?? document.body)
  await settleSwap(panel)
  // The deleted variable comes back in its place, not at the end.
  expect(rowTexts()).toEqual(names)
})

test('a field with pending text keeps its own undo, and menus hold undo back', async () => {
  const { store, collection } = storeWithColor()
  store.graph.createVariable('beta-spacing', 'FLOAT', collection.id, 8)
  const panel = await open(store)
  await clickRow(panel, variableRow('beta-spacing'))
  await typeAndCommit(panel, inspectorName(), 'gap-spacing')

  await clickRow(panel, variableRow('gap-spacing'))
  await fillInput(panel, inspectorName(), 'gap-spacing-draft')
  // The field takes the key itself: the document keeps its rename.
  expect(pressUndo(inspectorName())).toBe(false)
  await settleSwap(panel)
  expect(variableRows().filter((row) => row.textContent?.includes('gap-spacing'))).toHaveLength(1)
  inspectorName().blur()

  variableRow('gap-spacing').dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
  )
  await settleFully(panel)
  expect(byId('variables-row-menu')).not.toBeNull()
  pressUndo(need('variables-row-menu'))
  await settleSwap(panel)
  expect(variableRows().filter((row) => row.textContent?.includes('gap-spacing'))).toHaveLength(1)
  pressKey(need('variables-row-menu'), 'Escape')
  await settleFully(panel)
})

test('search finds variables by CSS name and by value', async () => {
  const { store, collection } = storeWithColor()
  store.graph.createVariable('gap-spacing', 'FLOAT', collection.id, 8)
  const panel = await open(store)
  const search = need('variables-search-input') as HTMLInputElement
  const cssName = '--gap-spacing'

  await fillInput(panel, search, cssName)
  await settleSwap(panel)
  expect(variableRows()).toHaveLength(1)
  expect(variableRows()[0]?.textContent).toContain('gap-spacing')

  await clickRow(panel, variableRow('gap-spacing'))
  expect(byId('token-inspector')).not.toBeNull()

  await fillInput(panel, search, '#FF0000')
  await settleSwap(panel)
  expect(variableRows()).toHaveLength(1)
  expect(variableRows()[0]?.textContent).toContain('primary-color')
  // The search hid the selected token, so it is no longer selected or editable.
  expect(byId('token-inspector')).toBeNull()
  expect(byId('collection-inspector')).not.toBeNull()
})
