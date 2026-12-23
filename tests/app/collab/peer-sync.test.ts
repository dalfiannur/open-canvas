import { afterEach, beforeEach, expect, spyOn, test, type Mock } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'

import { until } from '#tests/helpers/components/app/shell'
import { useMemoryRooms } from '#tests/helpers/components/collab'

const rooms = useMemoryRooms()

/** Collaboration reports what goes wrong to the console, as the app's own errors do. */
let errors: Mock<typeof console.error>
beforeEach(() => {
  errors = spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  errors.mockRestore()
})

function pageOf(store: EditorStore) {
  return store.state.currentPageId
}

function layer(store: EditorStore, id: string) {
  const node = getNodeOrThrow(store.graph, id)
  return { name: node.name, x: node.x, y: node.y }
}

test('two peers synchronize editing, awareness, departure, and reconnect', async () => {
  const roomId = rooms.newRoomId()
  const host = rooms.share(roomId, 'Host')
  const guest = rooms.join(roomId, 'Guest')
  await rooms.settle()
  expect(host.session.peers.value).toHaveLength(1)
  expect(guest.session.peers.value).toHaveLength(1)

  const node = host.store.graph.createNode('RECTANGLE', pageOf(host.store), {
    name: 'Shared rectangle',
    x: 160,
    y: 140,
    width: 120,
    height: 80
  })
  await until(() => guest.store.graph.getNode(node.id)?.name === 'Shared rectangle')

  // The guest edits and selects it; the host gets both the edit and where the guest is.
  guest.store.updateNode(node.id, { name: 'Edited by Guest', x: 320 })
  guest.store.select([node.id])
  await until(() => host.store.graph.getNode(node.id)?.name === 'Edited by Guest')
  await until(() => host.session.peers.value[0]?.selection?.[0] === node.id)
  expect(host.session.peers.value.map((peer) => peer.selection)).toEqual([[node.id]])

  // While the network is cut both sides edit; once it is mended, both edits are in both documents.
  rooms.network.cut()
  guest.store.updateNode(node.id, { y: 280 })
  host.store.updateNode(node.id, { name: 'Host partition edit' })
  await until(() => rooms.network.queued() > 0)
  expect(layer(host.store, node.id).y).toBe(140)
  rooms.network.mend()
  for (const peer of [host, guest]) {
    await until(() => layer(peer.store, node.id).name === 'Host partition edit')
    expect(layer(peer.store, node.id)).toMatchObject({ name: 'Host partition edit', y: 280 })
  }

  guest.session.updateCursor(420, 260, pageOf(guest.store))
  await until(() => host.store.state.presenceCursors.length === 1)
  expect(expectDefined(host.store.state.presenceCursors[0], 'cursor')).toMatchObject({
    kind: 'person',
    name: 'Guest',
    x: 420,
    y: 260
  })

  expect(errors).not.toHaveBeenCalled()
  rooms.leave(guest)
  await until(() => host.session.peers.value.length === 0)
  await until(() => host.store.state.presenceCursors.length === 0)

  // A guest who comes back gets what the host did while nobody was there.
  host.store.updateNode(node.id, { name: 'Edited while offline', y: 260 })
  const returned = rooms.join(roomId, 'Guest')
  await until(() => returned.store.graph.getNode(node.id)?.name === 'Edited while offline')
  expect(layer(returned.store, node.id).y).toBe(260)
  await until(() => host.session.peers.value.length === 1)
  expect(errors).not.toHaveBeenCalled()
})
