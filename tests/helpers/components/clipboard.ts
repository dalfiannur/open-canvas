import { defineComponent, h } from 'vue'

import type { EditorStore } from '@/app/editor/session'
import { bindEditorClipboard } from '@/app/shell/keyboard/clipboard'

import { modKey } from '#tests/helpers/components/canvas-input'
import type { CanvasMenuHarness } from '#tests/helpers/components/context-menu'
import { settleFully } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

export interface TauriClipboardWrite {
  cmd: string
  args: unknown
}

export interface TauriClipboardSnapshot {
  html: string
  text: string
  writes: TauriClipboardWrite[]
}

/** The desktop app's clipboard, as its plugin and commands answer the webview. */
export interface TauriClipboard {
  /** What a copy in Finder or Explorer leaves: the files' paths, no text; null cannot be read. */
  copyFiles(files: Record<string, Uint8Array | string | null>): void
  /** What a copy in Sketch leaves: its own pasteboard type, which only the app reads, and no text. */
  copySketch(layers: Uint8Array): void
  /** What a copy in another app's text field leaves: plain text only. */
  copyText(text: string): void
  /** Makes the plugin refuse to write HTML, as a locked-down system clipboard does. */
  rejectHTMLWrites(): void
  snapshot(): TauriClipboardSnapshot
  /** Takes the desktop runtime off the window again. */
  uninstall(): void
}

/**
 * Makes the window the desktop app's webview: its runtime answers the clipboard plugin's commands
 * and the app's own clipboard commands from the state a test sets, and refuses any other command.
 * Call after `installDom()`, and `uninstall()` before `uninstallDom()`.
 */
export function installTauriClipboard(): TauriClipboard {
  const state: TauriClipboardSnapshot = { text: '', html: '', writes: [] }
  let failHTMLWrites = false
  let files = new Map<string, Uint8Array | null>()
  let sketch: Uint8Array = new Uint8Array()

  const holds = (next: {
    html?: string
    text?: string
    files?: Map<string, Uint8Array | null>
    sketch?: Uint8Array
  }) => {
    state.html = next.html ?? ''
    state.text = next.text ?? ''
    files = next.files ?? new Map()
    sketch = next.sketch ?? new Uint8Array()
  }
  const arrayBuffer = (bytes: Uint8Array) => bytes.slice().buffer

  const invoke = async (cmd: string, args: Record<string, unknown> = {}) => {
    state.writes.push({ cmd, args })
    switch (cmd) {
      case 'plugin:clipboard-manager|write_html': {
        if (failHTMLWrites) throw new Error('Clipboard write failed')
        const html = String(args.html)
        holds({ html, text: String(args.altText ?? html) })
        return null
      }
      case 'plugin:clipboard-manager|write_text':
        holds({ text: String(args.text) })
        return null
      case 'plugin:clipboard-manager|read_text': {
        const text = state.html || state.text
        // As the plugin does when the clipboard holds no text.
        if (!text)
          throw new Error('The clipboard contents were not available in the requested format')
        return text
      }
      case 'sketch_clipboard_layers':
        return arrayBuffer(sketch)
      case 'clipboard_image_files':
        return [...files.keys()]
      case 'read_clipboard_image_file': {
        const bytes = files.get(String(args.path))
        if (!bytes) throw new Error('The clipboard lists no such image file.')
        return arrayBuffer(bytes)
      }
      default:
        throw new Error(`Unexpected Tauri command: ${cmd}`)
    }
  }
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: { invoke } })

  return {
    copyFiles: (copied) =>
      holds({
        files: new Map(
          Object.entries(copied).map(([path, data]) => [
            path,
            typeof data === 'string' ? new TextEncoder().encode(data) : data
          ])
        )
      }),
    copySketch: (layers) => holds({ sketch: layers }),
    copyText: (text) => holds({ text }),
    rejectHTMLWrites: () => {
      failHTMLWrites = true
    },
    snapshot: () => structuredClone(state),
    uninstall: () => Reflect.deleteProperty(window, '__TAURI_INTERNALS__')
  }
}

/** Binds the app's copy, cut and paste events on the window over `store`, as the app's keyboard does. */
export function mountClipboardEvents(store: EditorStore): Promise<MountedComponent> {
  const Host = defineComponent({
    setup() {
      bindEditorClipboard(store)
      return () => h('div')
    }
  })
  return mountInStore(Host, {}, store)
}

/** Fires a clipboard event of `type` on `target`, with `data` as the event's clipboard data when given. */
export function dispatchClipboardEvent(
  type: 'copy' | 'cut' | 'paste',
  target: EventTarget = window,
  data?: DataTransfer
): void {
  target.dispatchEvent(
    new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData: data })
  )
}

/** What a paste event holds: `entries` by type, and `files` as a file manager's picture copy adds. */
export function clipboardData(
  entries: Record<string, string> = {},
  files: File[] = []
): DataTransfer {
  const transfer = new DataTransfer()
  for (const [type, value] of Object.entries(entries)) transfer.setData(type, value)
  for (const file of files) transfer.items.add(file)
  return transfer
}

/** A file as the window's own `File`, which its data transfers accept. */
export function windowFile(bytes: Uint8Array, name: string, type: string): File {
  return new window.File([new Uint8Array(bytes)], name, { type })
}

/** Pastes `entries` as a paste event of the page does. */
export function pasteData(entries: Record<string, string>, target: EventTarget = window): void {
  dispatchClipboardEvent('paste', target, clipboardData(entries))
}

/** Opens the canvas menu's Copy/Paste as submenu, as the arrow key does, and chooses its item `testId`. */
export async function chooseFromCopyPasteAs(
  menu: CanvasMenuHarness,
  testId: string
): Promise<void> {
  const trigger = menu.item('context-copy-paste-as')
  if (!trigger) throw new Error('The menu has no Copy/Paste as submenu')
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  await settleFully(menu.panel)
  await menu.choose(testId)
}

/**
 * Presses `Mod+Alt+letter` on the window. happy-dom reports Control and Alt together as AltGr,
 * which a browser does only on Windows, and the app's hotkeys then ignore the chord; the event
 * here says AltGr is not held, as a browser's does.
 */
export function pressModAlt(letter: string): void {
  const event = new KeyboardEvent('keydown', {
    key: letter,
    code: `Key${letter.toUpperCase()}`,
    altKey: true,
    [modKey() === 'Meta' ? 'metaKey' : 'ctrlKey']: true,
    bubbles: true,
    cancelable: true
  })
  const modifierState = event.getModifierState.bind(event)
  Object.defineProperty(event, 'getModifierState', {
    value: (name: string) => name !== 'AltGraph' && modifierState(name)
  })
  window.dispatchEvent(event)
}
