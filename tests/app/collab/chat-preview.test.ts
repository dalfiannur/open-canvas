import 'fake-indexeddb/auto'
import { afterAll, beforeAll, expect, test } from 'bun:test'

import { waitFor } from '#tests/helpers/components/chat/panel'
import {
  documentState,
  previewKey,
  storeWithCanvas,
  useStreamingChat
} from '#tests/helpers/components/chat/render-run'
import { useMemoryRooms } from '#tests/helpers/components/collab'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

const scenario = {
  jsx: '<Frame name="Shared card" w={280} h={180} bg="#20242f" p={20}><Text size={24} color="#ffffff">Streaming preview</Text></Frame>',
  placement: { x: 80, y: 80 },
  pauseAfter: ['>Streaming']
}

const { open, startReply, advance, repliedRendered } = useStreamingChat()
const rooms = useMemoryRooms()

test("collaborators see the AI chat's streamed JSX on their own canvas before it commits", async () => {
  const hostStore = await storeWithCanvas()
  const guestStore = await storeWithCanvas()
  const roomId = rooms.newRoomId()
  const host = rooms.share(roomId, 'Host', hostStore)
  rooms.join(roomId, 'Guest', guestStore)
  await rooms.settle()
  expect(host.session.peers.value).toHaveLength(1)

  const { panel, stream } = await open(scenario, hostStore)
  await startReply('Render a card')
  await advance()

  // Mid-stream, the guest draws the card from the streamed JSX, though nothing is committed.
  expect(previewKey(hostStore)).not.toBe('')
  await waitFor(panel, () => previewKey(guestStore) !== '')
  expect(documentState(guestStore).children).toEqual([])

  // Once the tool runs, the preview gives way to the committed card on both screens.
  stream.complete()
  await repliedRendered()
  await waitFor(panel, () => previewKey(guestStore) === '')
  await waitFor(panel, () => documentState(guestStore).children.length === 1)
  // The tab closes after the test; a document with unsaved edits would ask what to do first.
  hostStore.markDocumentSaved()
})
