import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import FindPanel from '@/components/find/FindPanel.vue'

import { mountAppKeyboard, type AppKeyboard } from '#tests/helpers/components/app/keyboard'
import {
  openPopup,
  pressKey,
  pressMouse,
  settleFully,
  typeIntoInput,
  wait
} from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { settleUntil } from '#tests/helpers/components/settings-dialog'
import { createTextCard } from '#tests/helpers/find/scene'

beforeAll(installDom)
afterAll(async () => {
  // Menus close on timers that read the page.
  await wait(50)
  await uninstallDom()
})

/** The menu item that starts with `name`: type items go on to say how many layers they match. */
function menuEntry(role: string, name: string): HTMLElement {
  return expectDefined(
    [...document.querySelectorAll<HTMLElement>(`[role=${role}]`)].find((item) =>
      item.textContent?.trim().startsWith(name)
    ),
    name
  )
}

let keys: AppKeyboard | undefined
afterEach(() => {
  keys?.panel.unmount()
  keys = undefined
})

/** The Find panel over a card of `texts`, with the app's keyboard beside it. */
async function openFind(texts: string[], cardName = 'Card') {
  const store = createEditorStore()
  store.setViewportSize(1000, 700)
  const { cardId, textIds } = createTextCard(
    store.graph,
    store.state.currentPageId,
    cardName,
    texts
  )
  keys = await mountAppKeyboard(store, FindPanel)
  const { panel } = keys
  const selected = () => [...store.state.selectedIds]
  const results = () => [...panel.root.querySelectorAll<HTMLElement>('li button')]
  const status = () => panel.root.querySelector('[role=status]')?.textContent?.trim()
  const field = () =>
    expectDefined(panel.root.querySelector<HTMLInputElement>('input[type=search]'), 'search field')
  const buttonNamed = (name: string) =>
    expectDefined(
      [...panel.root.querySelectorAll<HTMLElement>('button')].find(
        (candidate) =>
          candidate.getAttribute('aria-label') === name || candidate.textContent?.trim() === name
      ),
      name
    )

  /** Types the query as a person does, and waits for the search that follows. */
  async function search(query: string): Promise<void> {
    typeIntoInput(field(), query)
    await wait(400)
    await settleFully(panel)
  }
  return { store, cardId, textIds, panel, selected, results, status, field, buttonNamed, search }
}

test('Find’s shortcut focuses the field, lists a row per match and walks them', async () => {
  const find = await openFind(['Pencil and pencil', 'a PENCIL', 'unrelated'])
  const [first, second] = find.textIds
  const { pressMod } = expectDefined(keys)

  pressMod('f', 'KeyF')
  await settleFully(find.panel)
  expect(document.activeElement).toBe(find.field())

  await find.search('pencil')
  expect(find.results()).toHaveLength(3)
  expect(find.status()).toBe('1 of 3')
  expect(find.selected()).toEqual([first])

  // Enter in the field steps on; Shift+Enter steps back, round past the start.
  pressKey(find.field(), 'Enter', { shiftKey: true })
  await settleFully(find.panel)
  expect(find.selected()).toEqual([second])

  pressMod('f', 'KeyF', { shiftKey: true })
  await settleFully(find.panel)
  expect(find.selected()).toEqual([first])
  pressMod('d', 'KeyD', { shiftKey: true })
  await settleFully(find.panel)
  expect(find.selected()).toEqual([second])

  await settleFully(find.panel)
  pressMouse(expectDefined(find.results()[0]))
  await settleFully(find.panel)
  expect(find.selected()).toEqual([first])

  await find.search('nowhere')
  expect(find.status()).toBe('No matches')
  expect(find.results()).toHaveLength(0)

  pressKey(find.field(), 'Escape')
  await settleFully(find.panel)
  expect(find.store.find.isOpen.value).toBe(false)
})

test('finds layers by name and narrows them to a type', async () => {
  const find = await openFind(['Pencil', 'unrelated'], 'Pencil card')
  find.store.find.open()
  await find.search('pencil')
  expect(find.results()).toHaveLength(2)

  await openPopup(find.panel, find.buttonNamed('Find options'))
  pressMouse(menuEntry('menuitemradio', 'Frame / Group'))
  await wait(400)
  await settleFully(find.panel)

  expect(find.results()).toHaveLength(1)
  expect(find.selected()).toEqual([find.cardId])
})

test('replaces one match and goes to the next, or all of them in one undo step', async () => {
  const find = await openFind(['Pencil and pencil', 'a PENCIL'])
  const texts = () => find.textIds.map((id) => find.store.graph.getNode(id)?.text)
  find.store.find.open()
  await find.search('pencil')

  await openPopup(find.panel, find.buttonNamed('Find options'))
  pressMouse(menuEntry('menuitemcheckbox', 'Replace'))
  await settleFully(find.panel)
  const replacement = expectDefined(
    find.panel.root.querySelector<HTMLInputElement>('input[aria-label="Replace with"]'),
    'replacement field'
  )
  expect(document.activeElement).toBe(replacement)
  typeIntoInput(replacement, 'pen')
  await settleFully(find.panel)

  // A press while a replacement is still running is ignored, so each one waits for the last.
  const finished = (last: string) => () =>
    !find.store.find.replaceRunning.value && texts()[1] === last
  pressMouse(find.buttonNamed('Replace'))
  await settleUntil(find.panel, finished('a PENCIL'))
  expect(texts()).toEqual(['Pen and pencil', 'a PENCIL'])

  pressMouse(find.buttonNamed('Replace all'))
  await settleUntil(find.panel, finished('a PEN'))
  expect(texts()).toEqual(['Pen and pen', 'a PEN'])

  find.store.undo.undo()
  await settleFully(find.panel)
  expect(texts()).toEqual(['Pen and pencil', 'a PENCIL'])
})
