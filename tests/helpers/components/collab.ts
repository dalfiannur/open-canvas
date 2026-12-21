import { afterEach, beforeEach, spyOn, type Mock } from 'bun:test'

import { defineComponent, h, provide, ref, type Component } from 'vue'

import { createMemoryRooms } from '@open-pencil/test-support/collab/memory-transport'

import { generateRoomId } from '@/app/collab/awareness'
import { useCollabIdentity } from '@/app/collab/identity'
import { openRoomSession, type RoomSession } from '@/app/collab/session'
import * as transport from '@/app/collab/transport'
import { COLLAB_KEY, useCollab } from '@/app/collab/use'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { getTabForStore } from '@/app/tabs'
import { PEER_COLORS } from '@/constants'

import { settle } from '#tests/helpers/async'
import { partitionable } from '#tests/helpers/collab/partition'
import { removeAllTabs } from '#tests/helpers/components/app-shell'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/** The collaboration UI's context over the active tab, as the workspace provides it. */
export function mountWithCollab(
  component: Component,
  props: Record<string, unknown>,
  store: EditorStore
): Promise<MountedComponent> {
  const Host = defineComponent({
    setup() {
      provide(COLLAB_KEY, useCollab())
      return () => h(component, props)
    }
  })
  return mountInStore(Host, {}, store)
}

let named = false

const noSavedCopy = () => ({ whenSynced: Promise.resolve(), destroy: () => undefined })

/** A collaborator outside the app's tabs: a document, its room, and who it is there. */
export interface RoomPeer {
  store: EditorStore
  session: RoomSession
}

export interface MemoryRooms {
  /** Lets what peers sent, and the replies it brings, arrive. */
  settle(): Promise<void>
  /** Holds back what peers send, and delivers it once mended. */
  network: ReturnType<typeof partitionable>
  /** A fresh room ID: each test meets its own room, so no room keeps another's saved copy. */
  newRoomId(): string
  /** Shares a document into `roomId` as `name`, the way another person's app does. */
  share(roomId: string, name: string, store?: EditorStore): RoomPeer
  /** Joins `roomId` as `name` outside the app's tabs, a document of its own to fill. */
  join(roomId: string, name: string, store?: EditorStore): RoomPeer
  /** Takes a peer out of its room, as closing its window does. */
  leave(peer: RoomPeer): void
}

/**
 * Puts every room the app opens, and the collaborators `share` and `join` make, on one network in
 * memory, for the tests of this file. Tabs and rooms the test opened are closed after it.
 */
export function useMemoryRooms(): MemoryRooms {
  const peers = new Set<RoomPeer>()
  let rooms = createMemoryRooms()
  let network = partitionable(rooms.join)
  let spy: Mock<typeof transport.joinCollabRoom> | undefined

  beforeEach(() => {
    rooms = createMemoryRooms()
    network = partitionable(rooms.join)
    spy = spyOn(transport, 'joinCollabRoom').mockImplementation(network.join)
  })

  afterEach(async () => {
    spy?.mockRestore()
    // A document that is a tab's is the tab's to dispose, as closing it does.
    const own = [...peers].filter((peer) => !getTabForStore(peer.store))
    for (const peer of peers) peer.session.dispose()
    peers.clear()
    // A closed tab takes its room with it, which the tab list tells once it has settled.
    removeAllTabs()
    for (const peer of own) peer.store.dispose()
    await settle()
    // The name is the app's own, kept across sessions: the test's is not.
    if (named) useCollabIdentity().setName('')
    named = false
  })

  function open(
    origin: 'shared' | 'joined',
    roomId: string,
    name: string,
    store = createEditorStore()
  ): RoomPeer {
    const session = openRoomSession({
      roomId,
      store,
      origin,
      joinRoom: network.join,
      openSavedCopy: noSavedCopy,
      identity: { name: ref(name), color: PEER_COLORS[peers.size % PEER_COLORS.length] }
    })
    const peer = { store, session }
    peers.add(peer)
    if (origin === 'shared') session.shareDocument()
    return peer
  }

  return {
    settle: () => rooms.settle(),
    get network() {
      return network
    },
    newRoomId: generateRoomId,
    share: (roomId, name, store) => open('shared', roomId, name, store),
    join: (roomId, name, store) => open('joined', roomId, name, store),
    leave(peer) {
      peer.session.dispose()
      peers.delete(peer)
    }
  }
}

/** Names this person in every room the app joins, as the name field of the share popover does. */
export function nameThisPerson(name: string): void {
  named = true
  useCollabIdentity().setName(name)
}
