import { computed, defineComponent, h, type Component } from 'vue'

import type { EditorStore } from '@/app/editor/session'
import { createKeyboardActions } from '@/app/shell/keyboard/actions'
import { registerKeyboardShortcuts } from '@/app/shell/keyboard/registry'

import { modKey } from '#tests/helpers/components/canvas-input'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

export interface AppKeyboard {
  panel: MountedComponent
  /** Presses `key` with the app's `Mod` held, on the window, as a keyboard does. */
  pressMod(key: string, code: string, init?: KeyboardEventInit): void
  /** Presses `key` on the window. */
  press(key: string, code: string, init?: KeyboardEventInit): void
}

/**
 * The keyboard as the app binds it: the editor's keys and the app's own, such as split view and
 * Toggle UI, over `store`, bound to the window. Files and tabs do nothing here. `beside` is
 * rendered in the same app, so it shares the keyboard's open overlays, as the app's panels do.
 */
export async function mountAppKeyboard(
  store: EditorStore,
  beside?: Component
): Promise<AppKeyboard> {
  const nothing = () => undefined
  const Host = defineComponent({
    setup() {
      registerKeyboardShortcuts({
        store,
        actions: createKeyboardActions({ store, isMobile: computed(() => false) }),
        openFileDialog: nothing,
        closeActiveTab: nothing,
        createTab: nothing,
        openNewFileTab: nothing,
        switchAdjacentTab: nothing
      })
      return () => (beside ? h(beside) : h('div'))
    }
  })
  const panel = await mountInStore(Host, {}, store)
  const press = (key: string, code: string, init: KeyboardEventInit = {}) => {
    const event = { key, code, bubbles: true, cancelable: true, ...init }
    window.dispatchEvent(new KeyboardEvent('keydown', event))
    window.dispatchEvent(new KeyboardEvent('keyup', event))
  }
  return {
    panel,
    press,
    pressMod: (key, code, init = {}) =>
      press(key, code, { ...init, [modKey() === 'Meta' ? 'metaKey' : 'ctrlKey']: true })
  }
}
