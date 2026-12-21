import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { range } from 'es-toolkit'
import { reactive } from 'vue'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { createTab } from '@/app/tabs'
import CommandPalette from '@/components/commands/CommandPalette.vue'

import { settle } from '#tests/helpers/automation/handlers'
import { removeAllTabs } from '#tests/helpers/components/app-shell'
import { settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  click,
  controlNamed,
  controlsNamed,
  fieldLabelled,
  fill,
  settleUntil
} from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(async () => {
  removeAllTabs()
  await uninstallDom()
})

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  removeAllTabs()
})

/** The palette in a document tab, closed until the shortcut opens it. */
async function mountPalette(store: EditorStore = createEditorStore()) {
  createTab(store)
  const props = reactive({
    open: false,
    'onUpdate:open': (open: boolean) => {
      props.open = open
    }
  })
  mounted = await mountInStore(CommandPalette, props, store)
  return { panel: mounted, store, props }
}

async function openPalette(panel: MountedComponent) {
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true })
  )
  await settleFully(panel)
  return controlNamed('dialog', 'Command palette')
}

/** What each option of the palette is called: its label and what follows it, as a screen reader says it. */
function optionNames(palette: HTMLElement): string[] {
  return [...palette.querySelectorAll<HTMLElement>('[role=option]')].map((option) =>
    [...option.children]
      .filter((part) => part.localName === 'span' && part.textContent)
      .map((part) => part.textContent)
      .join(' ')
      .trim()
  )
}

function optionNamed(palette: HTMLElement, name: string | RegExp): HTMLElement {
  const options = [...palette.querySelectorAll<HTMLElement>('[role=option]')]
  const index = optionNames(palette).findIndex((text) =>
    typeof name === 'string' ? text === name : name.test(text)
  )
  if (index === -1) throw new Error(`No option named ${String(name)}`)
  return options[index]
}

const searchField = (palette: HTMLElement) =>
  fieldLabelled<HTMLInputElement>('Search commands', palette)

/** Picks an option as a click does: Reka's list selects on the press and the click that follows. */
async function choose(panel: MountedComponent, option: HTMLElement) {
  await click(panel, option)
}

function pageNamed(store: EditorStore, name: string): string {
  const page = store.graph.getPages().find((candidate) => candidate.name === name)
  if (!page) throw new Error(`No page ${name}`)
  return page.id
}

const currentPageName = (store: EditorStore) => store.graph.getNode(store.state.currentPageId)?.name

test('opens, searches, and closes', async () => {
  const { panel, props } = await mountPalette()
  const palette = await openPalette(panel)
  expect(props.open).toBe(true)

  const search = searchField(palette)
  expect(document.activeElement).toBe(search)
  await fill(panel, search, 'zoom')
  expect(optionNames(palette).some((name) => /Zoom to fit/.test(name))).toBe(true)
  expect(optionNames(palette).some((name) => /new/i.test(name))).toBe(false)

  document.activeElement?.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
  )
  await settleFully(panel)
  expect(props.open).toBe(false)
  expect(controlsNamed('dialog', 'Command palette')).toHaveLength(0)
})

test('exposes contextual export labels', async () => {
  const { panel } = await mountPalette()
  const palette = await openPalette(panel)
  await fill(panel, searchField(palette), 'export')

  expect(optionNames(palette).some((name) => name.includes('Export selection as PNG'))).toBe(true)
  expect(optionNames(palette).some((name) => name.includes('Export selection as SVG'))).toBe(true)
})

test('lists recent pages and finds other pages by name', async () => {
  const { panel, store } = await mountPalette()
  for (const name of ['Alpha', 'Beta', 'Gamma']) store.graph.addPage(name)
  await settle(store.switchPage(pageNamed(store, 'Alpha')))
  await settle(store.switchPage(pageNamed(store, 'Beta')))

  const palette = await openPalette(panel)
  const names = optionNames(palette)
  expect(names).toContain('Alpha Recent')
  expect(names).toContain('Page 1 Recent')
  expect(names.some((name) => name.startsWith('Beta'))).toBe(false)
  expect(names.some((name) => name.startsWith('Gamma'))).toBe(false)

  await fill(panel, searchField(palette), 'gamma')
  await choose(panel, optionNamed(palette, 'Gamma'))
  await settleUntil(panel, () => currentPageName(store) === 'Gamma')
  expect(controlsNamed('dialog', 'Command palette')).toHaveLength(0)
})

test('goes to any page in a page step', async () => {
  const { panel, store } = await mountPalette()
  for (const name of ['Delta', 'Epsilon']) store.graph.addPage(name)
  const current = currentPageName(store)

  const palette = await openPalette(panel)
  await choose(panel, optionNamed(palette, 'Go to page…'))
  expect(optionNamed(palette, `${current} Current page`).getAttribute('aria-disabled')).toBe('true')
  await click(panel, button(palette, 'Back'))
  expect(optionNames(palette)).toContain('Go to page…')

  await choose(panel, optionNamed(palette, 'Go to page…'))
  await choose(panel, optionNamed(palette, 'Epsilon'))
  await settleUntil(panel, () => currentPageName(store) === 'Epsilon')
  expect(controlsNamed('dialog', 'Command palette')).toHaveLength(0)
})

test('lists every page in a page step, beyond the search result limit', async () => {
  const { panel, store } = await mountPalette()
  for (const n of range(1, 15)) store.graph.addPage(`Chapter ${n}`)

  const palette = await openPalette(panel)
  await choose(panel, optionNamed(palette, 'Go to page…'))
  expect(optionNames(palette).some((name) => name.startsWith('Chapter 14'))).toBe(true)
})
