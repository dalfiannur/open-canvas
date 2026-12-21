import { expectDefined } from '@open-pencil/test-support/assert'

import { byTestId } from '#tests/helpers/components/chat-panel'
import { settleFully } from '#tests/helpers/components/interact'
import type { MountedComponent } from '#tests/helpers/components/mount'

/** An image file as the file dialog hands it over. */
export async function imageFile(path: string, type = 'image/png'): Promise<File> {
  const name = path.split('/').at(-1) ?? path
  return new File([await Bun.file(path).bytes()], name, { type })
}

/**
 * A drag event carrying `files`. A window's own `File` is not the runtime's, and the app reads
 * the runtime's, so the transfer is a plain object listing the files as a drag does: items
 * while it is over, files once dropped.
 */
export function dragEvent(type: string, files: File[]): DragEvent {
  const event = new DragEvent(type, { bubbles: true, cancelable: true })
  const dataTransfer = {
    dropEffect: 'none',
    items: files.map((file) => ({ kind: 'file', type: file.type })),
    files
  }
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  return event
}

/**
 * Drags `files` onto the chat panel as the window does: enter, then over. `drop` ends the drag
 * with a drop. Returns whether the chat took the drag, which it signals by cancelling `dragover`.
 */
export async function dragOntoChat(
  chat: MountedComponent,
  files: File[],
  { drop = true }: { drop?: boolean } = {}
): Promise<boolean> {
  const panel = expectDefined(byTestId(chat.root, 'chat-panel'), 'chat panel')
  panel.dispatchEvent(dragEvent('dragenter', files))
  const accepted = !panel.dispatchEvent(dragEvent('dragover', files))
  if (drop) panel.dispatchEvent(dragEvent('drop', files))
  await settleFully(chat)
  return accepted
}

/** The drag's overlay over the composer, when it shows. */
export function dropOverlay(chat: MountedComponent): HTMLElement | null {
  return chat.root.querySelector<HTMLElement>('[data-slot="drop-overlay"]')
}
