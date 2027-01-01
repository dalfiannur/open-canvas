import { describe, expect, test } from 'bun:test'

import { generateRoomId } from '@/app/collab/awareness'
import { parseRoomInput } from '@/app/collab/room/id'

const ROOM = 'abcdefghijklmnopqrstuvwxyz012345'

describe('room links and IDs', () => {
  test('reads the room ID from a bare ID or a room link, whatever surrounds it', () => {
    for (const input of [
      ROOM,
      `  ${ROOM}  `,
      `https://app.example.com/rooms/${ROOM}`,
      `https://app.example.com/rooms/${ROOM}/`,
      `https://app.example.com/rooms/${ROOM}?test#layers`,
      `opencanvas.localhost/rooms/${ROOM}#x`,
      `opencanvas://join?room=${ROOM}`,
      `opencanvas://join/?room=${ROOM}&test#x`
    ]) {
      expect(parseRoomInput(input)).toBe(ROOM)
    }
  })

  test('refuses text that is not a room ID, so it never joins a room nobody shared', () => {
    for (const input of [
      '',
      'e2e-collaboration-room',
      ROOM.slice(1),
      `${ROOM}0`,
      ROOM.toUpperCase(),
      `https://app.example.com/rooms/${ROOM.slice(0, 31)}!`,
      `https://app.example.com/demo`,
      `opencanvas://open?room=${ROOM}`,
      'opencanvas://join'
    ]) {
      expect(parseRoomInput(input)).toBeNull()
    }
  })
})

test('new collaboration invitation credentials use 32 base36 characters', () => {
  const roomId = generateRoomId()
  expect(roomId).toMatch(/^[a-z0-9]{32}$/)
})
