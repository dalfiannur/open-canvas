import { toUint8Array } from 'js-base64'

/** A one-pixel PNG, so a test's photos and images need no network or files. */
export const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
)

const IHDR_WIDTH_OFFSET = 16

/**
 * Gives the page a `createImageBitmap` that sizes a PNG from its header, as a browser's decodes it;
 * the test window has none. `restore` takes it away.
 */
export function installPNGDecoder(): () => void {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap')
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    writable: true,
    value: async (blob: Blob) => {
      const header = new DataView(await blob.arrayBuffer())
      return {
        width: header.getUint32(IHDR_WIDTH_OFFSET),
        height: header.getUint32(IHDR_WIDTH_OFFSET + 4),
        close: () => undefined
      }
    }
  })
  return () => {
    if (saved) Object.defineProperty(globalThis, 'createImageBitmap', saved)
    else Reflect.deleteProperty(globalThis, 'createImageBitmap')
  }
}

/**
 * A drag event of `type` carrying `transfer`: the test window's `DragEvent` is a plain `Event`
 * that ignores the transfer, so it is set on the event as a browser's holds it.
 */
export function dragEvent(type: string, transfer: DataTransfer): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: transfer })
  return event
}
