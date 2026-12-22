import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import PagesPanel from '@/components/PagesPanel.vue'

import { mountWithCollab } from '#tests/helpers/components/collab'
import { pressMouse, settleFully, typeIntoInput, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { settleUntil } from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(async () => {
  // Menus close on timers that read the page.
  await wait(50)
  await uninstallDom()
})

let panel: MountedComponent
beforeEach(async () => {
  panel = await mountWithCollab(PagesPanel, {}, createEditorStore())
  await settleFully(panel)
})
afterEach(() => panel.unmount())

const testId = (id: string) => `[data-test-id=${JSON.stringify(id)}]`
const items = () => [...panel.root.querySelectorAll<HTMLElement>(testId('pages-item'))]
const rows = () => [...panel.root.querySelectorAll<HTMLElement>(testId('pages-row'))]
const pageNames = () => panel.store.graph.getPages().map(({ name }) => name)
const addPage = () =>
  pressMouse(expectDefined(panel.root.querySelector(testId('pages-add')), 'add button'))

async function press(target: Element): Promise<void> {
  pressMouse(target)
  await settleFully(panel)
}

async function rightClick(row: HTMLElement): Promise<void> {
  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
  await settleFully(panel)
}

const menuItem = (id: string) => expectDefined(document.querySelector<HTMLElement>(testId(id)), id)

async function renameWith(text: string, commit: () => void): Promise<void> {
  const input = expectDefined(
    panel.root.querySelector<HTMLInputElement>(testId('pages-item-input')),
    'rename input'
  )
  expect(document.activeElement).toBe(input)
  typeIntoInput(input, text)
  commit()
  await settleFully(panel)
}

const pressEnter = () =>
  document.activeElement?.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true })
  )

describe('the pages panel', () => {
  test('lists the document’s page and current page', () => {
    expect(items().map((item) => item.textContent)).toEqual(['Page 1'])
    expect(rows()[0]?.hasAttribute('data-active')).toBe(true)
  })

  test('adding a page lists it, selects it, and leaves it empty', async () => {
    const [first] = panel.store.graph.getPages()
    // Switching pages waits for the page to be prepared, longer on a loaded machine than one settle.
    const onPage = (id: string | undefined) => () => panel.store.state.currentPageId === id
    addPage()
    await settleFully(panel)

    const pages = panel.store.graph.getPages()
    expect(pages).toHaveLength(2)
    expect(items()).toHaveLength(2)
    await settleUntil(panel, onPage(pages[1]?.id))
    expect(panel.store.state.currentPageId).toBe(pages[1]?.id)
    expect(panel.store.graph.getChildren(panel.store.state.currentPageId)).toHaveLength(0)
    expect(rows()[1]?.hasAttribute('data-active')).toBe(true)

    // A shape drawn here belongs to this page alone, and switching back finds the first one empty.
    panel.store.createShape('RECTANGLE', 100, 100, 80, 60)
    expect(panel.store.graph.getChildren(panel.store.state.currentPageId)).toHaveLength(1)
    await press(expectDefined(items()[0]))
    await settleUntil(panel, onPage(first?.id))
    expect(panel.store.state.currentPageId).toBe(first?.id)
    expect(panel.store.graph.getChildren(panel.store.state.currentPageId)).toHaveLength(0)
    await press(expectDefined(items()[1]))
    await settleUntil(panel, onPage(pages[1]?.id))
    expect(panel.store.graph.getChildren(panel.store.state.currentPageId)).toHaveLength(1)
  })

  test('double-click renames a page in a focused field, Enter commits', async () => {
    expectDefined(items()[0]).dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, cancelable: true })
    )
    await settleFully(panel)
    await renameWith('My Page', pressEnter)

    expect(pageNames()).toEqual(['My Page'])
    expect(items()[0]?.textContent).toBe('My Page')
  })

  test('leaving the rename field commits it', async () => {
    expectDefined(items()[0]).dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, cancelable: true })
    )
    await settleFully(panel)
    await renameWith('Outside Click Page', () =>
      document.activeElement?.dispatchEvent(new FocusEvent('blur', { bubbles: false }))
    )

    expect(pageNames()).toEqual(['Outside Click Page'])
    expect(panel.root.querySelector(testId('pages-item-input'))).toBeNull()
  })

  test('the context menu renames a page in a focused field', async () => {
    await rightClick(expectDefined(rows()[0]))
    await press(menuItem('pages-context-rename'))
    await renameWith('From Menu', pressEnter)

    expect(pageNames()).toEqual(['From Menu'])
  })

  test('the context menu deletes the page it was opened on', async () => {
    addPage()
    addPage()
    await settleFully(panel)
    const [, second] = panel.store.graph.getPages()

    await rightClick(expectDefined(rows()[1]))
    await press(menuItem('pages-context-delete'))

    expect(panel.store.graph.getPages()).toHaveLength(2)
    expect(panel.store.graph.getNode(expectDefined(second).id)).toBeUndefined()
    expect(items()).toHaveLength(2)
  })

  test('the last page cannot be deleted', async () => {
    await rightClick(expectDefined(rows()[0]))

    expect(menuItem('pages-context-delete').hasAttribute('data-disabled')).toBe(true)
    panel.store.deletePage(panel.store.state.currentPageId)
    expect(pageNames()).toEqual(['Page 1'])
  })

  test('deleting the current page shows an adjacent one', async () => {
    addPage()
    addPage()
    await settleFully(panel)
    const [first, second, third] = panel.store.graph.getPages()
    expect(panel.store.state.currentPageId).toBe(third?.id)

    panel.store.deletePage(panel.store.state.currentPageId)
    await settleFully(panel)

    expect(panel.store.graph.getPages().map(({ id }) => id)).toEqual([first?.id, second?.id])
    expect(panel.store.state.currentPageId).toBe(second?.id)
    expect(rows().map((row) => row.hasAttribute('data-active'))).toEqual([false, true])
  })
})
