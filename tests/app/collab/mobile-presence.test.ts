import 'fake-indexeddb/auto'
import { afterAll, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { roomForStore, shareDocument } from '@/app/collab/rooms'
import { createTab } from '@/app/tabs'
import MobileHud from '@/components/MobileHud/MobileHud.vue'

import { byTestId } from '#tests/helpers/components/chat/panel'
import { mountWithCollab, nameThisPerson, useMemoryRooms } from '#tests/helpers/components/collab'
import { openPopup, pressKey, settleFully } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

const rooms = useMemoryRooms()

test('mobile presence popover returns focus and disconnects the peer', async () => {
  nameThisPerson('Mobile')
  const tab = createTab()
  shareDocument(tab.store, rooms.newRoomId())
  const hud = await mountWithCollab(MobileHud, {}, tab.store)
  const trigger = () => byTestId(hud.root, 'mobile-presence')
  const opened = expectDefined(trigger(), 'presence button')
  expect(opened.getAttribute('aria-label')).toBe('In this room: Mobile')

  opened.focus()
  await openPopup(hud, opened)
  expect(button(document.body, 'Disconnect')).toBeDefined()
  pressKey(document.body, 'Escape')
  await settleFully(hud)
  expect(document.activeElement).toBe(opened)
  expect(document.querySelector('[role=dialog]')).toBeNull()

  await openPopup(hud, opened)
  button(document.body, 'Disconnect').click()
  await settleFully(hud)
  expect(trigger()).toBeUndefined()
  expect(roomForStore(tab.store)).toBeUndefined()
  hud.unmount()
})
