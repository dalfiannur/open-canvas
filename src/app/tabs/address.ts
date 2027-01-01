import { watch } from 'vue'
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router'

import { isRoomId } from '@/app/collab/room/id'
import { activeRoom } from '@/app/collab/rooms'

import { activeTab } from './index'

export const ROOM_ROUTE_PREFIX = '/rooms/'

export function roomRoutePath(roomId: string): string {
  return `${ROOM_ROUTE_PREFIX}${roomId}`
}

/** The path for the active tab: its room's link, or `/` after leaving one. */
export function tabPathFor(roomId: string | null, current: string): string {
  if (roomId && isRoomId(roomId)) return roomRoutePath(roomId)
  return current.startsWith(ROOM_ROUTE_PREFIX) ? '/' : current
}

/**
 * Keeps the address bar on the active tab's shared room, and back to `/` for anything else, so a
 * reload or a copied URL opens what is on screen.
 */
export function syncTabAddress(router: Router, route: RouteLocationNormalizedLoaded): () => void {
  return watch(
    [() => activeRoom.value?.roomId ?? null, () => activeTab.value?.id],
    ([roomId]) => {
      const path = tabPathFor(roomId, route.path)
      if (path === route.path) return
      void router.replace({ path, query: route.query, hash: route.hash })
    },
    { immediate: true }
  )
}
