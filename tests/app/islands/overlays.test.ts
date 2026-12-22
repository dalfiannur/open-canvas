import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import { chooseOption, settleFully } from '#tests/helpers/components/interact'
import {
  allByRole,
  byRole,
  byText,
  click,
  elapse,
  hover,
  island,
  press,
  previewing,
  resetPointer,
  startPreview,
  textShown
} from '#tests/helpers/components/island/islands'
import {
  createOverlay,
  createSwitch,
  moveIntoOverlayContent,
  setSwitchBehaviour,
  variantLayerId,
  type OverlayKind
} from '#tests/helpers/components/island/scenes'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { comboboxNamed, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let store: EditorStore
let preview: MountedComponent | undefined
const mounted: MountedComponent[] = []

afterEach(async () => {
  if (preview && previewing(store)) await press(preview, 'Escape')
  for (const each of mounted.splice(0)) each.unmount()
  preview = undefined
  resetPointer()
})

/** Starts preview on the store's document, which the test's panels and islands share. */
async function run(): Promise<MountedComponent> {
  preview = await startPreview(store)
  mounted.push(preview)
  return preview
}

/** A previewed overlay of `kind` in its frame: the island, its trigger, and an item of its content. */
async function previewed(kind: OverlayKind, options?: { openOnly?: boolean }) {
  store = createEditorStore()
  const { frameId } = createOverlay(store, kind, options)
  const running = await run()
  const screen = island(running, frameId)
  return {
    preview: running,
    screen,
    trigger: () => expectDefined(screen.querySelector<HTMLElement>('[aria-haspopup]'), 'trigger'),
    apple: () => textShown(screen, 'Apple')
  }
}

test('a popover opens on its trigger, and closes on Escape', async () => {
  const { preview, screen, trigger, apple } = await previewed('popover')
  // A trigger drawn as a frame is a button to assistive technology.
  expect(byRole(screen, 'button', 'Pick a fruit').getAttribute('aria-haspopup')).toBe('dialog')
  expect(apple()).toBe(false)
  await click(preview, trigger())
  expect(trigger().getAttribute('aria-expanded')).toBe('true')
  expect(apple()).toBe(true)
  await press(preview, 'Escape')
  expect(apple()).toBe(false)
  await click(preview, trigger())
  expect(apple()).toBe(true)
})

test('a tooltip shows while its trigger is hovered', async () => {
  const { preview, screen, trigger, apple } = await previewed('tooltip')
  hover(trigger())
  await elapse(preview, 400)
  expect(apple()).toBe(true)
  // The open tooltip describes its trigger.
  const describedBy = expectDefined(trigger().getAttribute('aria-describedby'), 'description')
  expect(screen.getElementById(describedBy)?.textContent).toMatch(/Apple/)
  hover(null)
  await preview.settle()
  expect(apple()).toBe(false)
})

test('Escape closes a tooltip the pointer opened, and stays in preview', async () => {
  const { preview, trigger, apple } = await previewed('tooltip')
  hover(trigger())
  await elapse(preview, 400)
  expect(apple()).toBe(true)
  await press(preview, 'Escape')
  expect(apple()).toBe(false)
  expect(trigger().isConnected).toBe(true)
  expect(previewing(store)).toBe(true)
})

test('a tooltip focus opened stays open when the pointer leaves', async () => {
  const { preview, trigger, apple } = await previewed('tooltip')
  hover(trigger())
  trigger().focus()
  await preview.settle()
  expect(apple()).toBe(true)
  hover(null)
  await preview.settle()
  expect(apple()).toBe(true)
  trigger().blur()
  await preview.settle()
  expect(apple()).toBe(false)
})

test('a select takes the item chosen in it as the value its trigger shows', async () => {
  const { preview, screen, trigger, apple } = await previewed('select')
  expect(trigger().textContent).toContain('Pick a fruit')
  await click(preview, trigger())
  expect(trigger().getAttribute('aria-expanded')).toBe('true')
  // A heading in the list is not an item: pressing it chooses nothing.
  await click(preview, byText(screen, 'Fruits'))
  expect(trigger().textContent).toContain('Pick a fruit')
  expect(apple()).toBe(true)
  await click(preview, byRole(screen, 'option', 'Banana'))
  expect(trigger().textContent).toContain('Banana')
  expect(apple()).toBe(false)
})

test('the keyboard opens a select on its first item, moves among items, and chooses one', async () => {
  const { preview, screen, trigger } = await previewed('select')
  trigger().focus()
  await press(preview, 'ArrowDown')
  await settleFully(preview)
  expect(screen.activeElement).toBe(byRole(screen, 'option', 'Apple'))
  await press(preview, 'ArrowDown')
  expect(screen.activeElement).toBe(byRole(screen, 'option', 'Banana'))
  await press(preview, 'Enter')
  expect(trigger().textContent).toContain('Banana')
  expect(screen.activeElement).toBe(trigger())
})

test('the arrows leave a popover closed; only lists open on them', async () => {
  const { preview, trigger, apple } = await previewed('popover')
  trigger().focus()
  await press(preview, 'ArrowDown')
  expect(apple()).toBe(false)
  await press(preview, 'Enter')
  expect(apple()).toBe(true)
})

test('a hover card stays open while focus is in its content', async () => {
  const { preview, screen, trigger, apple } = await previewed('hoverCard')
  trigger().focus()
  await preview.settle()
  expect(apple()).toBe(true)
  // Focus moves into the content, as Tab to a link in it would.
  const layerOfApple = byText(screen, 'Apple')
  layerOfApple.tabIndex = -1
  layerOfApple.focus()
  // Past the hover card's close delay.
  await elapse(preview, 400)
  expect(apple()).toBe(true)
})

test('a dropdown menu closes when an item is chosen', async () => {
  const { preview, screen, trigger } = await previewed('dropdownMenu')
  await click(preview, trigger())
  expect(byRole(screen, 'menu')).toBeDefined()
  await click(preview, byText(screen, 'Apple'))
  expect(textShown(screen, 'Apple')).toBe(false)
})

test("a menu's label and separator are no items: the keys pass them, and a press chooses nothing", async () => {
  const { preview, screen, trigger } = await previewed('dropdownMenu')
  trigger().focus()
  await press(preview, 'ArrowDown')
  await settleFully(preview)
  expect(screen.activeElement).toBe(byRole(screen, 'menuitem', 'Apple'))
  expect(allByRole(screen, 'menuitem')).toHaveLength(2)
  expect(allByRole(screen, 'separator')).toHaveLength(1)
  await click(preview, byText(screen, 'Fruits'))
  expect(byRole(screen, 'menu')).toBeDefined()
})

test("a layer's Role in a menu makes it a label that preview never offers, in one undo step", async () => {
  store = createEditorStore()
  const { frameId } = createOverlay(store, 'dropdownMenu')
  // Apple in the open variant's content, which preview shows while the menu is open.
  store.select([variantLayerId(store, 'Open=On', 'Apple')])
  const panel = await mountInStore(DesignPanel, {}, store)
  mounted.push(panel)
  const role = () => comboboxNamed(section(panel.root, 'Behaviour'), 'Role')
  expect(role().textContent).toMatch(/Item/)
  await chooseOption(panel, role(), 'Label')
  expect(role().textContent).toMatch(/Label/)

  const running = await run()
  const screen = island(running, frameId)
  await click(
    running,
    expectDefined(screen.querySelector<HTMLElement>('[aria-haspopup]'), 'trigger')
  )
  expect(allByRole(screen, 'menuitem')).toHaveLength(1)
  expect(allByRole(screen, 'menuitem', 'Banana')).toHaveLength(1)
  await press(running, 'Escape')
  await press(running, 'Escape')
  expect(previewing(store)).toBe(false)

  store.undo.undo()
  await panel.settle()
  expect(role().textContent).toMatch(/Item/)
})

test('a dialog dims its frame behind it while open, and Escape closes it', async () => {
  const { preview, screen, trigger, apple } = await previewed('dialog')
  const backdrops = () => screen.querySelectorAll('[data-island-backdrop]').length
  expect(backdrops()).toBe(0)
  await click(preview, trigger())
  expect(byRole(screen, 'dialog', 'Fruits')).toBeDefined()
  expect(backdrops()).toBe(1)
  expect(apple()).toBe(true)
  await press(preview, 'Escape')
  expect(backdrops()).toBe(0)
  expect(apple()).toBe(false)
})

test('Escape closes a select open in a dialog, and leaves the dialog open', async () => {
  store = createEditorStore()
  const select = createOverlay(store, 'select')
  // The dialog's content, and the select in it, are drawn only in its Open variant: the select
  // is found where the dialog shows open.
  const dialog = createOverlay(store, 'dialog', { openOnly: true })
  moveIntoOverlayContent(store, { layerId: select.frameId, overlayFrameId: dialog.frameId })
  const running = await run()
  const screen = island(running, dialog.frameId)
  const triggerOf = (popup: string) =>
    expectDefined(screen.querySelector<HTMLElement>(`[aria-haspopup="${popup}"]`), popup)
  await click(running, triggerOf('dialog'))
  expect(allByRole(screen, 'dialog')).toHaveLength(1)
  await click(running, triggerOf('listbox'))
  expect(allByRole(screen, 'listbox')).toHaveLength(1)
  await press(running, 'Escape')
  expect(allByRole(screen, 'listbox')).toHaveLength(0)
  expect(allByRole(screen, 'dialog')).toHaveLength(1)
  await press(running, 'Escape')
  expect(allByRole(screen, 'dialog')).toHaveLength(0)
})

test("a menu whose content only its Open variant draws lists that content's items", async () => {
  const { preview, screen, trigger } = await previewed('dropdownMenu', { openOnly: true })
  trigger().focus()
  await press(preview, 'ArrowDown')
  await settleFully(preview)
  expect(screen.activeElement).toBe(byRole(screen, 'menuitem', 'Apple'))
  expect(allByRole(screen, 'menuitem')).toHaveLength(2)
  expect(allByRole(screen, 'separator')).toHaveLength(1)
  await press(preview, 'ArrowDown')
  await press(preview, 'Enter')
  expect(allByRole(screen, 'menu')).toHaveLength(0)
})

test('a select whose content only its Open variant draws takes the item chosen in it', async () => {
  const { preview, screen, trigger } = await previewed('select', { openOnly: true })
  await click(preview, trigger())
  await click(preview, byRole(screen, 'option', 'Banana'))
  expect(trigger().textContent).toContain('Banana')
  expect(allByRole(screen, 'listbox')).toHaveLength(0)
})

test("a switch only a popover's Open variant draws in its content works while it is open", async () => {
  store = createEditorStore()
  const toggle = createSwitch(store)
  setSwitchBehaviour(store, toggle.setId)
  const { frameId } = createOverlay(store, 'popover', { openOnly: true })
  // The switch is in the open content alone, not on the page.
  moveIntoOverlayContent(store, {
    layerId: toggle.instanceId,
    overlayFrameId: frameId,
    name: 'Wifi'
  })
  const running = await run()
  const screen = island(running, frameId)
  const trigger = () =>
    expectDefined(screen.querySelector<HTMLElement>('[aria-haspopup]'), 'trigger')
  await click(running, trigger())
  expect(byRole(screen, 'switch').getAttribute('aria-checked')).toBe('false')
  await click(running, byRole(screen, 'switch'))
  expect(byRole(screen, 'switch').getAttribute('aria-checked')).toBe('true')
  // It keeps its state while the popover closes and opens again.
  await press(running, 'Escape')
  expect(allByRole(screen, 'switch')).toHaveLength(0)
  await click(running, trigger())
  expect(byRole(screen, 'switch').getAttribute('aria-checked')).toBe('true')
})
