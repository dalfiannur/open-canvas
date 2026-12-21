import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { Component } from 'vue'

import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { FollowTarget } from '@/app/presence/types'
import ChatRunLocation from '@/components/chat/ChatRunLocation.vue'
import PresenceAvatars from '@/components/collab-panel/PresenceAvatars.vue'
import { colors, room } from '@/components/presence/examples/room'
import FollowFrame from '@/components/presence/FollowFrame.vue'
import PresenceList from '@/components/presence/PresenceList.vue'
import PresenceMarkers from '@/components/presence/PresenceMarkers.vue'
import type { PresencePersonRow } from '@/components/presence/rows'

import { openPopup, pressKey, settleFully, typeIntoInput } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

async function show(component: Component, props: Record<string, unknown>) {
  mounted = await mountInStore(component, props)
  await settleFully(mounted)
  return mounted
}

const crowd: PresencePersonRow[] = [
  ...room,
  { clientId: 4, name: 'Cleo', color: colors.cleo, agents: [] },
  { clientId: 5, name: 'Eli', color: colors.ben, agents: [] },
  { clientId: 6, name: 'Fay', color: colors.ana, agents: [] }
]

const queryButton = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('button')].find((el) => el.getAttribute('aria-label') === name)

test('more people than fit collapse into +N, which lists everyone', async () => {
  const view = await show(PresenceAvatars, { rows: crowd, following: null })
  const more = button(view.root, '2 more')
  expect(more.textContent).toContain('+2')
  // Only you and the next three show on their own.
  expect(queryButton(view.root, 'Follow Fay')).toBeUndefined()

  await openPopup(view, more)
  const list = expectDefined(
    document.querySelector<HTMLElement>('[data-test-id="collab-presence-list"]'),
    'everyone list'
  )
  expect(list.textContent).toContain('Fay')
  expect(list.textContent).toContain('Dana (you)')
})

test('your avatar shows the room is live and opens your menu with Leave room', async () => {
  let left = 0
  const view = await show(PresenceAvatars, {
    rows: room,
    following: null,
    connected: true,
    canLeave: true,
    onLeave: () => (left += 1)
  })
  expect(view.root.querySelector('[role=img][aria-label="Connected"]')).not.toBeNull()

  await openPopup(view, button(view.root, 'Dana (you)'))
  button(document.body, 'Leave room').click()
  expect(left).toBe(1)
})

test('a room that is not live shows no connected mark and offers no Leave room', async () => {
  const view = await show(PresenceAvatars, { rows: room.slice(0, 1), following: null })
  expect(view.root.querySelector('[role=img][aria-label="Connected"]')).toBeNull()
  await openPopup(view, button(view.root, 'Dana (you)'))
  expect(() => button(document.body, 'Leave room')).toThrow()
  // The menu did open: it lists you.
  expect(document.querySelector('[data-test-id="collab-self-menu"]')).not.toBeNull()
})

test("the keyboard reaches a collaborator's agents through the room list", async () => {
  const view = await show(PresenceAvatars, { rows: room, following: null })
  // A native button opens on Enter and Space as it does on a click.
  const everyone = button(view.root, 'In this room')
  everyone.focus()
  expect(document.activeElement).toBe(everyone)
  await openPopup(view, everyone)

  const follow = button(document.body, 'Follow Orbit')
  follow.focus()
  expect(document.activeElement).toBe(follow)
  expect(follow.tabIndex).toBeGreaterThanOrEqual(0)
})

test('the follow frame names an agent with its owner and offers to stop', async () => {
  let stopped = 0
  const view = await show(FollowFrame, {
    followed: { kind: 'agent', name: 'Orbit', owner: 'Ana', color: colors.ana },
    onStop: () => (stopped += 1)
  })
  expect(view.root.querySelector('[role=status]')?.textContent).toMatch(/Following Orbit \(Ana\)/)
  button(view.root, 'Stop following').click()
  expect(stopped).toBe(1)
})

test('lists people with their agents and what each agent is doing', async () => {
  const view = await show(PresenceList, { rows: room, following: null })
  const text = view.root.textContent ?? ''
  expect(text).toContain('Dana (you)')
  expect(text).toContain('Editing · Checkout')
  expect(text).toContain('Thinking · Cover')
  expect(text).toMatch(/Idle(?! ·)/)
  expect(queryButton(view.root, 'Follow Ana')).toBeDefined()
  expect(queryButton(view.root, 'Follow Dana')).toBeUndefined()
  // Only your own agents can be renamed.
  expect(queryButton(view.root, 'Rename Fern')).toBeDefined()
  expect(queryButton(view.root, 'Rename Orbit')).toBeUndefined()
})

test('renames your own agent inline, and Escape keeps the name', async () => {
  const renames: [string, string][] = []
  const view = await show(PresenceList, {
    rows: room,
    following: null,
    onRename: (id: string, name: string) => renames.push([id, name])
  })
  button(view.root, 'Rename Fern').click()
  await settleFully(view)
  const input = expectDefined(
    view.root.querySelector<HTMLInputElement>('input[aria-label="Agent name"]'),
    'name input'
  )
  await settleFully(view)
  expect(document.activeElement).toBe(input)

  pressKey(input, 'Escape')
  await settleFully(view)
  expect(view.root.querySelector('input[aria-label="Agent name"]')).toBeNull()
  expect(renames).toEqual([])

  // Enter commits what was typed.
  button(view.root, 'Rename Fern').click()
  await settleFully(view)
  const again = expectDefined(
    view.root.querySelector<HTMLInputElement>('input[aria-label="Agent name"]'),
    'name input'
  )
  typeIntoInput(again, 'Juniper')
  pressKey(again, 'Enter')
  await settleFully(view)
  expect(renames).toEqual([['fern', 'Juniper']])
})

test('offers to stop following the followed agent', async () => {
  const targets: (FollowTarget | null)[] = []
  const view = await show(PresenceList, {
    rows: room,
    following: { kind: 'agent', agentId: 'orbit' },
    onFollow: (target: FollowTarget | null) => targets.push(target)
  })
  button(view.root, 'Stop following Orbit').click()
  expect(queryButton(view.root, 'Follow Fern')).toBeDefined()
  expect(targets).toEqual([null])
})

const ana: Color = { r: 0.92, g: 0.34, b: 0.29, a: 1 }
const ben: Color = { r: 0.2, g: 0.55, b: 0.95, a: 1 }

test('page markers name everyone and summarize the overflow', async () => {
  const view = await show(PresenceMarkers, {
    entries: [
      { id: 'person:ana', kind: 'person', name: 'Ana', color: ana },
      { id: 'agent:orbit', kind: 'agent', name: 'Orbit', color: ana },
      { id: 'person:ben', kind: 'person', name: 'Ben', color: ben },
      { id: 'agent:pixel', kind: 'agent', name: 'Pixel', color: ben },
      { id: 'agent:fern', kind: 'agent', name: 'Fern', color: colors.you }
    ]
  })
  const markers = expectDefined(
    view.root.querySelector('[role=img][aria-label="Ana, Orbit, Ben, Pixel, Fern"]'),
    'markers'
  )
  expect(markers.textContent).toContain('+2')
})

test('page markers render nothing for an empty page', async () => {
  const view = await show(PresenceMarkers, { entries: [] })
  expect(view.root.querySelector('[role=img]')).toBeNull()
})

test('the chat names the page its reply works on and offers to go there', async () => {
  let opened = 0
  const view = await show(ChatRunLocation, {
    agent: 'Fern',
    page: 'Checkout',
    onOpen: () => (opened += 1)
  })
  expect(view.root.querySelector('[role=status]')?.textContent).toMatch(
    /Fern is working on “Checkout”/
  )
  button(view.root, 'Go to page').click()
  expect(opened).toBe(1)
})
