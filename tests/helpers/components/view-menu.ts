import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createTab } from '@/app/tabs'
import ZoomDropdown from '@/components/editor/ZoomDropdown.vue'
import AppMenu from '@/components/shell/AppMenu.vue'

import { openPopup, pressKey, settleFully } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'
import { activateStore } from '#tests/helpers/components/settings-dialog'

/**
 * A document tab on `store` in front of the window, as the app's menus act on the document in
 * front. The tabs live in the app's module state: close the tab with `closeTab` after the test.
 */
export function openDocumentTab(store: EditorStore): string {
  const tab = createTab(store)
  activateStore(store)
  return tab.id
}

/** The app's menu bar over the document in front. */
export function mountMenuBar(store: EditorStore): Promise<MountedComponent> {
  return mountInStore(AppMenu, {}, store)
}

/** A view's zoom menu button, as the status of the canvas and each split view's header hold it. */
export function mountZoomMenu(store: EditorStore, paneId?: string): Promise<MountedComponent> {
  return mountInStore(ZoomDropdown, paneId ? { paneId } : {}, store)
}

/** Opens the menu bar's top-level menu `name`, such as View. */
export async function openMenuBarMenu(panel: MountedComponent, name: string): Promise<void> {
  const trigger = [...panel.root.querySelectorAll<HTMLElement>('[role=menuitem]')].find(
    (element) => element.textContent?.trim() === name
  )
  await openPopup(panel, expectDefined(trigger, `menu ${name}`))
}

/** Opens the zoom menu of the view whose button is `trigger`. */
export function openZoomMenu(panel: MountedComponent, trigger?: HTMLElement): Promise<void> {
  const button =
    trigger ?? panel.root.querySelector<HTMLElement>('[data-test-id=zoom-dropdown-trigger]')
  return openPopup(panel, expectDefined(button, 'zoom menu button'))
}

type MenuRole = 'menuitem' | 'menuitemcheckbox'

/** What names a menu entry: its text without the shortcut after it. */
function entryName(entry: HTMLElement): string {
  return (entry.querySelector('span')?.textContent ?? entry.textContent ?? '').trim()
}

/** The open menus' entries of `role` whose name matches: a string is the whole name, ignoring case. */
export function menuEntries(role: MenuRole, name: string | RegExp): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[role=${role}]`)].filter((entry) => {
    const text = entryName(entry)
    return typeof name === 'string' ? text.toLowerCase() === name.toLowerCase() : name.test(text)
  })
}

/** The one open menu entry named `name`. */
export function menuEntry(role: MenuRole, name: string | RegExp): HTMLElement {
  const found = menuEntries(role, name)
  if (found.length !== 1)
    throw new Error(`Expected one ${role} named ${String(name)}, found ${found.length}`)
  return expectDefined(found[0], 'menu entry')
}

/** Closes the open menus as Escape does, and lets them go. */
export async function closeMenus(panel: MountedComponent): Promise<void> {
  const open = document.querySelector<HTMLElement>('[role=menu]')
  pressKey(open ?? document.body, 'Escape')
  await settleFully(panel)
}
