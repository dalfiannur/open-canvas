import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { recentIcons } from '@/app/editor/icons/history'
import type { EditorStore } from '@/app/editor/session'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { closeTab, createDocumentTabWith, getTabsSnapshot } from '@/app/tabs'

import {
  alertDialog,
  mountDesignChrome,
  maybeButton,
  maybeProperty,
  maybeSection
} from '#tests/helpers/components/design-panel'
import { stubIconSource, type IconRequests } from '#tests/helpers/components/icons'
import {
  enterNumberField,
  openPopup,
  pressKey,
  pressMouse,
  settleFully,
  typeIntoInput
} from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  button,
  dialogNamed,
  groupNamed,
  optionMatching,
  popupEntry,
  propertyField,
  section,
  spinbutton
} from '#tests/helpers/components/query'
import {
  click,
  closeSettings,
  controlNamed,
  testId
} from '#tests/helpers/components/settings-dialog'

let requests: IconRequests
let restoreIcons: () => void
beforeAll(() => {
  installDom()
  const source = stubIconSource()
  requests = source.requests
  restoreIcons = source.restore
})
afterAll(async () => {
  restoreIcons()
  await uninstallDom()
})

let panel: MountedComponent | undefined
let store: EditorStore
beforeEach(async () => {
  requests.search = 0
  requests.sets = 0
  requests.searchPrefixes = []
  recentIcons.value = []
  // The menubar offers the Object menu while a document is in front.
  const tab = await createDocumentTabWith('design', () => Promise.resolve())
  store = tab.store
  panel = await mountDesignChrome(store)
})
afterEach(async () => {
  panel?.unmount()
  panel = undefined
  for (const tab of getTabsSnapshot()) await closeTab(tab.id, 'discard')
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
})

/** The open picker named `name`; the page holds it in a popup. */
function picker(name: string): HTMLElement {
  return expectDefined(dialogNamed(name), `${name} dialog`)
}

/** The icons a picker lists, by name. */
function options(root: ParentNode): string[] {
  return [...root.querySelectorAll('[role=option]')].map((o) => o.getAttribute('aria-label') ?? '')
}

async function pick(name: string, query: string, icon: string) {
  const open = panel
  if (!open) throw new Error('No panel')
  const dialog = picker(name)
  typeIntoInput(expectDefined(dialog.querySelector('input'), 'search field'), query)
  await until(open, () => options(dialog).includes(icon), `${icon} to be listed`)
  pressMouse(expectDefined(dialog.querySelector(`[role=option][aria-label="${icon}"]`), icon))
  await until(open, () => dialogNamed(name) === undefined, `${name} to close`)
}

/** The toolbar's button that opens the picker. */
const insertButton = (root: ParentNode) => button(root, 'Insert icon')

/** What the Icon section's picker shows as the icon, its name and set. */
const iconName = (open: MountedComponent) => propertyField(open.root, 'icon-name').textContent ?? ''

async function insertSquare() {
  const open = expectDefined(panel, 'panel')
  await openPopup(open, insertButton(open.root))
  await pick('Insert icon', 'shape', 'square')
  await until(open, () => maybeProperty(open.root, 'icon-name') !== null, 'the icon section')
  expect(iconName(open)).toContain('square')
}

test('the toolbar inserts a picked icon, selected, as one undo step', async () => {
  await insertSquare()

  const icon = expectDefined(store.selectedNode.value, 'selected icon')
  expect(icon).toMatchObject({ type: 'FRAME', name: 'square', width: 24 })
  expect(icon.childIds).toHaveLength(1)
  // The search previews and the placed icon load the set once between them.
  expect(requests).toMatchObject({ search: 1, sets: 1 })

  store.undo.undo()
  expect(store.graph.getChildren(store.state.currentPageId)).toEqual([])
})

test('the Object menu opens the same picker', async () => {
  const open = expectDefined(panel, 'panel')
  await openPopup(open, testId('menubar-object'))
  pressMouse(popupEntry('menuitem', 'Insert Icon…'))
  await until(open, () => dialogNamed('Insert icon') !== undefined, 'the picker to open')
  await pick('Insert icon', 'shape', 'ring')

  expect(store.selectedNode.value).toMatchObject({ name: 'ring' })
})

test('the Icon section swaps the glyph in place, undoably', async () => {
  const open = expectDefined(panel, 'panel')
  await insertSquare()
  const before = expectDefined(store.selectedNode.value, 'icon')
  const { id, x, y } = before

  await openPopup(open, button(section(open.root, 'Icon'), 'Swap icon'))
  await pick('Swap icon', 'shape', 'ring')

  await until(open, () => iconName(open).includes('ring'), 'the swapped icon')
  expect(store.selectedNode.value).toMatchObject({ id, x, y, name: 'ring' })

  store.undo.undo()
  await until(open, () => iconName(open).includes('square'), 'the undone swap')
})

test('the Icon section recolors the icon', async () => {
  const open = expectDefined(panel, 'panel')
  await insertSquare()
  const pathId = store.selectedNode.value?.childIds[0] ?? ''
  const fill = () => store.graph.getNode(pathId)?.fills[0]?.color

  const hex = expectDefined(
    propertyField(open.root, 'icon-color').querySelector<HTMLInputElement>(
      '[data-test-id="color-hex-input"]'
    ),
    'hex input'
  )
  hex.focus()
  // A field commits on `change`, which a browser fires on Enter and on leaving the field.
  hex.value = 'FF0000'
  hex.dispatchEvent(new Event('change', { bubbles: true }))
  await open.settle()

  expect(fill()).toMatchObject({ r: 1, g: 0, b: 0 })
  store.undo.undo()
  expect(fill()).toMatchObject({ r: 0, g: 0, b: 0 })
})

test('a chosen set is browsed without a query, and a query searches only it', async () => {
  const open = expectDefined(panel, 'panel')
  await openPopup(open, insertButton(open.root))
  const dialog = picker('Insert icon')
  await openPopup(open, button(dialog, 'Icon set'))
  const set = optionMatching(document.body, /Test Icons/)
  pressMouse(set)
  await until(open, () => options(dialog).length === 2, 'the set to list')

  // Each icon of the set shows once, under the set or ahead of it as recent.
  expect(options(dialog)).toHaveLength(2)
  expect(requests.search).toBe(0)

  typeIntoInput(expectDefined(dialog.querySelector('input'), 'search field'), 'shape')
  await until(open, () => requests.searchPrefixes.length > 0, 'the search')
  expect(requests.searchPrefixes).toEqual(['test'])
  await until(open, () => options(dialog).length === 2, 'the results')

  pressKey(document.body, 'Escape')
  await until(open, () => dialogNamed('Insert icon') === undefined, 'the picker to close')
})

test('icons in the file and picked lately come first', async () => {
  const open = expectDefined(panel, 'panel')
  await insertSquare()
  await openPopup(open, insertButton(open.root))
  const dialog = picker('Insert icon')
  await until(open, () => groupNamed(dialog, 'In this file') !== undefined, 'the file group')
  expect(options(expectDefined(groupNamed(dialog, 'In this file'), 'group'))).toEqual(['square'])
  pressKey(document.body, 'Escape')
  await until(open, () => dialogNamed('Insert icon') === undefined, 'the picker to close')

  // With the icon gone from the file, it is still among the recent ones.
  store.selectAll()
  store.deleteSelected()
  expect(store.graph.getChildren(store.state.currentPageId)).toEqual([])
  await open.settle()
  await openPopup(open, insertButton(open.root))
  const again = picker('Insert icon')
  await until(open, () => groupNamed(again, 'Recent') !== undefined, 'the recent group')
  expect(options(expectDefined(groupNamed(again, 'Recent'), 'group'))).toEqual(['square'])
  pressKey(document.body, 'Escape')
  await until(open, () => dialogNamed('Insert icon') === undefined, 'the picker to close')
})

test('an edited icon says so, asks before a swap discards the edit, and resets or detaches', async () => {
  const open = expectDefined(panel, 'panel')
  await insertSquare()
  const iconId = expectDefined(store.selectedNode.value, 'icon').id
  const pathId = expectDefined(store.selectedNode.value?.childIds[0], 'icon path')
  // Rotate the icon's path, as someone editing its artwork would, then select the icon again.
  store.select([pathId])
  await open.settle()
  await enterNumberField(open, spinbutton(open.root, 'Rotation'), '15')
  store.select([iconId])
  await open.settle()
  const iconSection = () => section(open.root, 'Icon')
  expect(maybeProperty(open.root, 'icon-modified')).not.toBeNull()

  await openPopup(open, button(iconSection(), 'Swap icon'))
  const swap = picker('Swap icon')
  typeIntoInput(expectDefined(swap.querySelector('input'), 'search field'), 'shape')
  await until(open, () => options(swap).includes('ring'), 'ring to be listed')
  pressMouse(expectDefined(swap.querySelector('[role=option][aria-label="ring"]'), 'ring'))
  await until(open, () => alertDialog() !== undefined, 'the confirmation')
  pressMouse(button(expectDefined(alertDialog(), 'confirmation'), 'Cancel'))
  await until(open, () => alertDialog() === undefined, 'the confirmation to close')
  expect(iconName(open)).toContain('square')

  pressMouse(button(iconSection(), 'Reset to the original icon'))
  await until(open, () => maybeProperty(open.root, 'icon-modified') === null, 'the reset')
  expect(maybeProperty(open.root, 'icon-modified')).toBeNull()
  expect(store.selectedNode.value?.childIds).toHaveLength(1)

  pressMouse(button(iconSection(), 'Detach icon'))
  await until(open, () => maybeSection(open.root, 'Icon') === null, 'the detach')
  expect(maybeSection(open.root, 'Icon')).toBeNull()
})

test('Object › Insert Icon opens the picker while its button is hidden from the toolbar', async () => {
  const open = expectDefined(panel, 'panel')
  const customizeToolbar = async () => {
    testId('toolbar').dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    )
    await settleFully(open)
    pressMouse(popupEntry('menuitem', 'Customize toolbar…'))
    await settleFully(open)
    return testId('settings-toolbar-panel')
  }
  try {
    const settings = await customizeToolbar()
    await click(open, controlNamed('switch', 'Show Insert icon', settings))
    await closeSettings(open)
    expect(maybeButton(open.root, 'Insert icon')).toBeNull()

    await openPopup(open, testId('menubar-object'))
    pressMouse(popupEntry('menuitem', 'Insert Icon…'))
    await until(open, () => dialogNamed('Insert icon') !== undefined, 'the picker to open')
    pressKey(document.body, 'Escape')
    await until(open, () => dialogNamed('Insert icon') === undefined, 'the picker to close')
  } finally {
    const reset = await customizeToolbar()
    await click(open, button(reset, 'Reset to default'))
    await closeSettings(open)
  }
})
