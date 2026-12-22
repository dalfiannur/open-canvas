import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { shareDocument } from '@/app/collab/rooms'
import { setActiveEditorStore } from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session'
import { createTab } from '@/app/tabs'
import PagesPanel from '@/components/PagesPanel.vue'

import { until } from '#tests/helpers/components/app/shell'
import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import { byTestId } from '#tests/helpers/components/chat/panel'
import { mountWithCollab, nameThisPerson, useMemoryRooms } from '#tests/helpers/components/collab'
import { mountEditorCanvas, releaseEditorCanvas } from '#tests/helpers/components/editor-canvas'
import { settleFully, wait } from '#tests/helpers/components/interact'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installCanvasDom)
afterAll(uninstallDom)

const rooms = useMemoryRooms()

const mounted: MountedComponent[] = []
afterEach(() => {
  for (const panel of mounted.splice(0)) panel.unmount()
  releaseEditorCanvas()
})

test("a guest's page list shows which page the sharer is on, and who is there on hover", async () => {
  nameThisPerson('Host')
  const roomId = rooms.newRoomId()
  // The sharer's tab, with its canvas on screen; the room opens as Share does.
  const store = createEditorStore()
  await attachCanvas(store)
  const hostTab = createTab(store)
  const pageId = store.state.currentPageId
  store.graph.createNode('RECTANGLE', pageId, { name: 'Card', width: 80, height: 60 })
  const room = shareDocument(store, roomId)
  const guest = rooms.join(roomId, 'Guest', createEditorStore())
  await rooms.settle()
  expect(guest.session.hasDocument.value).toBe(true)
  expect(room.status.value).toBe('live')

  // A pointer over the canvas, as people move it, not a call to the room.
  const canvas = await mountEditorCanvas(hostTab.store)
  mounted.push(canvas)
  canvas.move(120, 80)
  canvas.move(160, 100)
  await until(() => guest.session.peers.value[0]?.cursor?.pageId === pageId)

  setActiveEditorStore(guest.store)
  const pages = await mountWithCollab(PagesPanel, {}, guest.store)
  mounted.push(pages)
  await settleFully(pages)
  const item = expectDefined(byTestId(pages.root, 'pages-item'), 'page')
  const markers = expectDefined(byTestId(item, 'presence-markers'), 'markers')
  expect(markers.getAttribute('aria-label')).toBe('Host')

  // Hovering the page shows who is there and lets the guest follow them.
  item.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }))
  await wait(400)
  await settleFully(pages)
  const card = expectDefined(byTestId(document.body, 'page-presence-card'), 'presence card')
  expect(button(card, `Follow ${'Host'}`)).toBeDefined()
})
