import 'fake-indexeddb/auto'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { joinRoom, roomById, roomForStore } from '@/app/collab/rooms'
import type { EditorStore } from '@/app/editor/session'
import { getActiveStore, getTabsSnapshot, createTab, switchTab } from '@/app/tabs'
import CollabPanel from '@/components/collab-panel/CollabPanel.vue'
import ActiveRoomOverlay from '@/components/collab-room/ActiveRoomOverlay.vue'

import { until } from '#tests/helpers/components/app/shell'
import { byTestId } from '#tests/helpers/components/chat/panel'
import { mountWithCollab, useMemoryRooms } from '#tests/helpers/components/collab'
import {
  openPopup,
  pressMouse,
  settleFully,
  typeIntoInput
} from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

const rooms = useMemoryRooms()

function firstPageId(store: EditorStore) {
  return expectDefined(store.graph.getPages()[0], 'first page').id
}

/** Adds a named rectangle to the first page and returns its ID. */
function addRectangle(store: EditorStore, name: string) {
  return store.graph.createNode('RECTANGLE', firstPageId(store), { name, width: 80, height: 60 }).id
}

function layerName(store: EditorStore, id: string) {
  return store.graph.getNode(id)?.name
}

async function openSharePopover(panel: Awaited<ReturnType<typeof mountWithCollab>>) {
  await openPopup(panel, expectDefined(byTestId(panel.root, 'collab-share-button'), 'share button'))
}

/** Pastes `text` in the popover's join field and presses Join. */
async function joinFromPopover(panel: Awaited<ReturnType<typeof mountWithCollab>>, text: string) {
  const input = expectDefined(
    byTestId(document.body, 'collab-join-input') as HTMLInputElement | undefined,
    'join field'
  )
  typeIntoInput(input, text)
  await panel.settle()
  pressMouse(expectDefined(byTestId(document.body, 'collab-join-room-button'), 'join button'))
  await settleFully(panel)
}

describe('room tabs', () => {
  test('joining from a document opens a new tab and leaves that document alone', async () => {
    const roomId = rooms.newRoomId()
    const host = rooms.share(roomId, 'Host')
    const hostNode = addRectangle(host.store, 'Room card')

    const own = createTab()
    const ownNode = addRectangle(own.store, 'My own work')
    const tabs = getTabsSnapshot().length
    const panel = await mountWithCollab(CollabPanel, {}, own.store)
    await openSharePopover(panel)
    await joinFromPopover(panel, `https://example.test/rooms/${roomId}/`)

    // The room opens in a tab of its own, which comes to the front with the host's document.
    expect(getTabsSnapshot()).toHaveLength(tabs + 1)
    const joined = getActiveStore()
    expect(joined).not.toBe(own.store)
    await until(() => layerName(joined, hostNode) === 'Room card')
    expect(layerName(joined, ownNode)).toBeUndefined()

    // The document it was opened from is as it was, in no room, and the host never saw it.
    switchTab(own.id)
    expect(layerName(own.store, ownNode)).toBe('My own work')
    expect(roomForStore(own.store)).toBeUndefined()
    expect(host.session.peers.value).toHaveLength(1)
    expect(layerName(host.store, ownNode)).toBeUndefined()
    panel.unmount()
  })

  test('a pasted link that is not a room says so and joins nothing', async () => {
    const own = createTab()
    const tabs = getTabsSnapshot().length
    const panel = await mountWithCollab(CollabPanel, {}, own.store)
    await openSharePopover(panel)
    await joinFromPopover(panel, 'https://example.test/rooms/nope')

    expect(byTestId(document.body, 'collab-join-error')).toBeDefined()
    expect(getTabsSnapshot()).toHaveLength(tabs)
    expect(roomForStore(own.store)).toBeUndefined()
    panel.unmount()
  })

  test('leaving a room keeps an unsaved copy of its document and says so', async () => {
    const roomId = rooms.newRoomId()
    const host = rooms.share(roomId, 'Host')
    const nodeId = addRectangle(host.store, 'Kept card')

    const session = expectDefined(joinRoom(roomId, { tabName: 'Shared file' }), 'room')
    const tab = expectDefined(
      getTabsSnapshot().find((candidate) => candidate.store === session.store),
      'room tab'
    )
    await until(() => layerName(tab.store, nodeId) === 'Kept card')
    const notice = await mountWithCollab(ActiveRoomOverlay, {}, tab.store)
    const panel = await mountWithCollab(CollabPanel, {}, tab.store)
    await openSharePopover(panel)
    pressMouse(expectDefined(byTestId(document.body, 'collab-leave'), 'Leave'))
    await settleFully(panel)

    expect(byTestId(notice.root, 'left-room-notice')).toBeDefined()
    expect(roomForStore(tab.store)).toBeUndefined()
    expect(layerName(tab.store, nodeId)).toBe('Kept card')
    expect(tab.store.hasUnsavedChanges()).toBe(true)
    await until(() => host.session.peers.value.length === 0)
    notice.unmount()
    panel.unmount()
  })

  test('two room tabs stay live at once, each syncing with its own room', async () => {
    const [roomA, roomB] = [rooms.newRoomId(), rooms.newRoomId()]
    const hostA = rooms.share(roomA, 'Host A')
    const hostB = rooms.share(roomB, 'Host B')

    const guestA = expectDefined(joinRoom(roomA, { tabName: 'A' }), 'room A')
    await rooms.settle()
    expect(guestA.status.value).toBe('live')
    const inRoomA = addRectangle(guestA.store, 'For A')
    const guestB = expectDefined(joinRoom(roomB, { tabName: 'B' }), 'room B')
    await rooms.settle()

    expect([guestA.status.value, guestB.status.value]).toEqual(['live', 'live'])
    expect(roomById(roomB)).toBe(guestB)
    expect(getActiveStore()).toBe(guestB.store)
    expect(layerName(hostA.store, inRoomA)).toBe('For A')
    expect(layerName(hostB.store, inRoomA)).toBeUndefined()
    for (const host of [hostA, hostB]) expect(host.session.peers.value).toHaveLength(1)
    // The tab in the back kept syncing: another edit by its host still arrives.
    const later = addRectangle(hostA.store, 'Later')
    await rooms.settle()
    expect(layerName(guestA.store, later)).toBe('Later')
  })
})
