import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { useCollabIdentity } from '@/app/collab/identity'
import { shareDocument } from '@/app/collab/rooms'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { addAgent, presenceOf } from '@/app/presence/registry'
import { createTab } from '@/app/tabs'
import CollabPanel from '@/components/collab-panel/CollabPanel.vue'
import PresenceAvatars from '@/components/collab-panel/PresenceAvatars.vue'
import { presenceRows } from '@/components/presence/rows'

import { request } from '#tests/helpers/automation/handlers'
import { mountAppKeyboard } from '#tests/helpers/components/app/keyboard'
import { until } from '#tests/helpers/components/app/shell'
import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import { byTestId } from '#tests/helpers/components/chat/panel'
import { mountWithCollab, nameThisPerson, useMemoryRooms } from '#tests/helpers/components/collab'
import { mountEditorCanvas, releaseEditorCanvas } from '#tests/helpers/components/editor-canvas'
import { openPopup, pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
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

/**
 * A shared document on screen as the host sees it: its tab with a canvas, the collaboration
 * panel and the keyboard, with a guest who joined.
 */
async function hostWithGuest() {
  nameThisPerson('Host')
  const roomId = rooms.newRoomId()
  const store = createEditorStore()
  await attachCanvas(store)
  createTab(store)
  shareDocument(store, roomId)
  const guest = rooms.join(roomId, 'Guest')
  await rooms.settle()
  const canvas = await mountEditorCanvas(store)
  const panel = await mountWithCollab(CollabPanel, {}, store)
  const keyboard = await mountAppKeyboard(store)
  mounted.push(canvas, panel, keyboard.panel)
  return { store, guest, panel, keyboard, canvas }
}

const frame = () => byTestId(document.body, 'follow-frame')

/** Hovers an avatar for as long as a card takes to open. */
async function hover(panel: MountedComponent, element: HTMLElement) {
  element.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }))
  await wait(300)
  await settleFully(panel)
}

function pageNamed(store: EditorStore, name: string) {
  return expectDefined(
    store.graph.getPages().find((page) => page.name === name),
    `page ${name}`
  )
}

test("a guest's agent shows on their avatar and can be followed until Escape", async () => {
  const { store, guest, panel, keyboard } = await hostWithGuest()
  store.graph.addPage('Checkout')
  await until(() => guest.store.graph.getPages().some((page) => page.name === 'Checkout'))
  const checkout = pageNamed(guest.store, 'Checkout')
  const agent = addAgent(guest.store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 300, y: 200, pageId: checkout.id } })
  await until(() => presenceOf(store).peers.value[0]?.agents.length === 1)
  await settleFully(panel)

  // The guest's avatar carries a count of their agents; hovering lists them.
  const avatar = expectDefined(byTestId(panel.root, 'collab-peer-avatar'), 'guest avatar')
  expect(avatar.textContent).toContain('1')
  await hover(panel, avatar)
  const card = expectDefined(byTestId(document.body, 'collab-peer-card'), 'guest card')
  expect(card.textContent).toContain(agent.name)
  expect(card.textContent).toContain('Editing · Checkout')

  pressMouse(button(card, `Follow ${agent.name}`))
  await until(() => store.state.currentPageId === checkout.id)
  await settleFully(panel)
  expect(frame()?.textContent).toContain(`Following ${agent.name}`)

  keyboard.press('Escape', 'Escape')
  await settleFully(panel)
  expect(frame()).toBeUndefined()
})

test('an MCP session shows as an agent at the layers it touches, to collaborators too', async () => {
  const { store, guest, panel } = await hostWithGuest()
  const card = store.graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Card',
    x: 240,
    y: 160,
    width: 200,
    height: 120
  })

  // A tool call as the MCP bridge delivers it, from a session of an outside client.
  await request('tool', {
    name: 'update_node',
    args: { id: card.id, name: 'Checkout card' },
    agent: { session: 'session-1', kind: 'mcp', client: 'claude-code' }
  })
  const agent = expectDefined(
    store.state.presenceCursors.find((entry) => entry.kind === 'agent'),
    'agent cursor'
  )
  expect(agent).toMatchObject({ x: 240, y: 160 })

  // With Follow agents on, as by default, its owner's view follows it as soon as it works.
  await settleFully(panel)
  expect(frame()?.textContent).toContain(`Following ${agent.name}`)
  pressMouse(button(expectDefined(frame(), 'follow frame'), 'Stop following'))
  await settleFully(panel)
  expect(frame()).toBeUndefined()

  // Its owner lists it on their avatar and can follow it again like any agent.
  await openPopup(panel, expectDefined(byTestId(panel.root, 'collab-local-avatar'), 'own avatar'))
  const menu = expectDefined(byTestId(document.body, 'collab-self-menu'), 'own menu')
  expect(menu.textContent).toContain(agent.name)
  pressMouse(button(menu, `Follow ${agent.name}`))
  await settleFully(panel)
  expect(frame()?.textContent).toContain(`Following ${agent.name}`)

  // Collaborators see it on its owner's avatar.
  await until(() => guest.session.peers.value[0]?.agents.length === 1)
  const guestSees = await mountWithCollab(
    PresenceAvatars,
    {
      rows: presenceRows(
        { name: 'Guest', color: useCollabIdentity().color, agents: [] },
        guest.session.peers.value,
        () => undefined
      ),
      following: null
    },
    guest.store
  )
  mounted.push(guestSees)
  expect(byTestId(guestSees.root, 'collab-peer-avatar')?.textContent).toContain('1')

  // When the session ends, the agent leaves.
  await request('agent_session_closed', { session: 'session-1' })
  await settleFully(panel)
  expect(frame()).toBeUndefined()
  expect(presenceOf(store).agents.value).toEqual([])
})
