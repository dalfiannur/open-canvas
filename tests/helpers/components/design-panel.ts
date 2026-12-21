import { defineComponent, h } from 'vue'

import { setActiveEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'
import AppMenu from '@/components/shell/AppMenu.vue'
import EditorToolbar from '@/components/toolbar/EditorToolbar.vue'

import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/** The Design panel's section named `name`, or null while the panel shows none by that name. */
export function maybeSection(root: ParentNode, name: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`section[aria-label=${JSON.stringify(name)}]`)
}

/** The element marked `data-property`, or null while the panel shows none. */
export function maybeProperty(root: ParentNode, property: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-property=${JSON.stringify(property)}]`)
}

/** The button with the accessible name `name`, or null while the page shows none. */
export function maybeButton(root: ParentNode, name: string): HTMLButtonElement | null {
  return (
    [...root.querySelectorAll<HTMLButtonElement>('button')].find(
      (element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === name
    ) ?? null
  )
}

/** The open confirmation, which the page holds in a popup. */
export function alertDialog(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>('[role=alertdialog]') ?? undefined
}

/** The menubar, toolbar, Design panel and Settings, as the editor's window lays them out. */
const DesignChrome = defineComponent({
  setup() {
    return () => h('div', [h(AppMenu), h(EditorToolbar), h(DesignPanel), h(SettingsDialog)])
  }
})

/**
 * Mounts the editor's chrome over `store`, which comes to the front as a tab does. The menubar
 * offers its document menus while a tab shows a document.
 */
export function mountDesignChrome(store: EditorStore): Promise<MountedComponent> {
  setActiveEditorStore(store)
  return mountInStore(DesignChrome, {}, store)
}
