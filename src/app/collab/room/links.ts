import * as v from 'valibot'

import { bindDesktopLinkQueue } from '@/app/tauri/link-queue'
import { IS_BROWSER, IS_TAURI } from '@/constants'

/** Desktop events and commands for `opencanvas://join?room=<id>` links (`desktop/src/launch/mod.rs`). */
export const ROOM_LINKS_EVENT = 'open-room-links'
const TAKE_PENDING_ROOMS = 'take_pending_rooms'

export function roomLinkURL(roomId: string): string {
  return `opencanvas://join?room=${encodeURIComponent(roomId)}`
}

/**
 * The link that invites someone into a room: the desktop app's own, which opens the app, or the
 * address this editor is served from in a browser.
 */
export function getShareURL(roomId: string): string {
  return IS_TAURI || !IS_BROWSER ? roomLinkURL(roomId) : `${window.location.origin}/rooms/${roomId}`
}

/**
 * Opens the rooms of `opencanvas://join` links the desktop app received, at startup and while
 * running. The native side validates each room ID; `open` validates it again before joining.
 */
export function bindDesktopRoomLinks(open: (roomId: string) => void): Promise<() => void> {
  return bindDesktopLinkQueue({
    event: ROOM_LINKS_EVENT,
    command: TAKE_PENDING_ROOMS,
    schema: v.string(),
    label: 'Room link',
    open
  })
}
