import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { FontFeature } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'

import { canvasTextInput } from '#tests/helpers/components/canvas-view'
import { maybeProperty } from '#tests/helpers/components/design-panel'
import {
  chooseOption,
  openPopup,
  pressKey,
  settleFully,
  typeIntoInput
} from '#tests/helpers/components/interact'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button, comboboxNamed, popupEntry, section } from '#tests/helpers/components/query'
import { openTextCanvas, type TextCanvas } from '#tests/helpers/components/text-canvas'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
let canvas: TextCanvas | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  canvas?.unmount()
  canvas = undefined
})

/** The panel over one Inter text, as a person selects it before editing its type details. */
async function openText() {
  const panel = (mounted = await mountInStore(DesignPanel))
  return textIn(panel.store, panel)
}

async function textIn(store: EditorStore, panel: Pick<MountedComponent, 'settle'>) {
  const id = store.createShape('TEXT', 120, 120, 300, 40)
  store.updateNode(id, { text: 'Hello world 0123', fontSize: 24 })
  store.select([id])
  await panel.settle()
  return {
    panel,
    store,
    id,
    typography: () => section(document.body, 'Typography'),
    node: () => expectDefined(store.graph.getNode(id), 'text')
  }
}

/** A button whose accessible name begins with `name`, as Playwright's `/^Underline/` finds it. */
function buttonStarting(root: ParentNode, name: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find((element) =>
    (element.getAttribute('aria-label') ?? '').startsWith(name)
  )
  if (!found) throw new Error(`No button starting "${name}"`)
  return found
}

async function press(panel: Pick<MountedComponent, 'settle'>, target: HTMLElement) {
  target.click()
  await settleFully(panel)
}

test('underline settings show while the text is underlined', async () => {
  const text = await openText()
  const settings = () => maybeProperty(text.typography(), 'decoration-settings')
  expect(settings()).toBeNull()

  await press(text.panel, buttonStarting(text.typography(), 'Underline'))
  expect(settings()).not.toBeNull()

  await chooseOption(text.panel, comboboxNamed(text.typography(), 'Underline style'), 'Wavy')
  await chooseOption(text.panel, comboboxNamed(text.typography(), 'Thickness mode'), 'Fixed')
  await press(text.panel, button(text.typography(), 'Add decoration color'))

  const underlined = text.node()
  expect(underlined.textDecoration).toBe('UNDERLINE')
  expect(underlined.textDecorationStyle).toBe('WAVY')
  expect(underlined.textDecorationThickness).toBeGreaterThan(0)
  expect(underlined.textDecorationFills).toHaveLength(1)
  expect(button(text.typography(), 'Remove decoration color')).toBeDefined()

  text.store.undoAction()
  expect(text.node().textDecorationFills).toEqual([])

  await press(text.panel, buttonStarting(text.typography(), 'Underline'))
  expect(settings()).toBeNull()
})

test('vertical trim sets cap height to baseline, and undoes', async () => {
  const text = await openText()
  await chooseOption(
    text.panel,
    comboboxNamed(text.typography(), 'Vertical trim'),
    'Cap height to baseline'
  )
  expect(text.node().leadingTrim).toBe('CAP_HEIGHT')
  text.store.undoAction()
  expect(text.node().leadingTrim).toBe('NONE')
})

test('the link field links the text, rejects what is not a link, and removes the link', async () => {
  const text = await openText()
  const field = () =>
    expectDefined(
      text.typography().querySelector<HTMLInputElement>('input[aria-label=Link]'),
      'link field'
    )
  const enter = async (value: string) => {
    field().focus()
    typeIntoInput(field(), value)
    await text.panel.settle()
    pressKey(field(), 'Enter')
    await settleFully(text.panel)
  }

  await enter('not a link')
  expect(field().getAttribute('aria-invalid')).toBe('true')
  expect(text.node().styleRuns).toEqual([])

  await enter('openpencil.dev')
  const link = { type: 'URL', value: 'https://openpencil.dev' } as const
  expect(text.node().styleRuns).toEqual([{ start: 0, length: 16, style: { hyperlink: link } }])
  expect(field().value).toBe('https://openpencil.dev')

  await press(text.panel, button(text.typography(), 'Remove link'))
  expect(field().value).toBe('')
})

test('Mod+K while editing links the selected characters', async () => {
  canvas = await openTextCanvas(undefined, DesignPanel)
  const text = await textIn(canvas.store, canvas)
  text.store.startTextEditing(text.id)
  const state = expectDefined(text.store.textEditor?.state, 'text editor state')
  state.selectionAnchor = 6
  state.cursor = 11
  text.store.textSelectionChanged()
  await canvas.settle()

  pressKey(canvasTextInput(), 'KeyK', { key: 'k', ctrlKey: true, metaKey: true })
  await canvas.settle()
  const field = expectDefined(
    text.typography().querySelector<HTMLInputElement>('input[aria-label=Link]'),
    'link field'
  )
  await until(canvas.typing, () => document.activeElement === field, 'the link field to take focus')
  expect(document.querySelector('[role=dialog][aria-label="Command palette"]')).toBeNull()
  typeIntoInput(field, 'openpencil.dev')
  pressKey(field, 'Enter')
  await canvas.settle()
  expect(text.node().styleRuns).toEqual([
    { start: 6, length: 5, style: { hyperlink: { type: 'URL', value: 'https://openpencil.dev' } } }
  ])
})

test("more features lists the font's own and turns them on", async () => {
  const text = await openText()
  await press(text.panel, button(text.typography(), 'More features'))
  const features = () =>
    expectDefined(maybeProperty(document.body, 'font-features'), 'font features')
  expect(features()).toBeDefined()

  const digits = () => button(features(), 'Open digits')
  await press(text.panel, digits())
  await chooseOption(text.panel, comboboxNamed(features(), 'Number style'), 'Tabular lining')

  expect(text.node().fontFeatures).toEqual([
    { tag: 'SS01', enabled: true },
    { tag: 'TNUM', enabled: true },
    { tag: 'LNUM', enabled: true }
  ])
  expect(digits().getAttribute('aria-checked')).toBe('true')
})

test('more features shows a number style the selected texts differ in as mixed', async () => {
  const text = await openText()
  const second = text.store.createShape('TEXT', 120, 220, 300, 40)
  const tabular: FontFeature[] = [{ tag: 'TNUM', enabled: true }]
  text.store.updateNode(second, { text: 'Second 0123', fontSize: 24, fontFeatures: tabular })
  text.store.select([text.id, second])
  await text.panel.settle()

  await press(text.panel, button(text.typography(), 'More features'))
  const features = expectDefined(maybeProperty(document.body, 'font-features'), 'font features')
  expect(comboboxNamed(features, 'Number style').textContent).toMatch(/Mixed/)
  expect(comboboxNamed(features, 'Position').textContent).toMatch(/Normal/)
})

test('small caps stay off for a font without them', async () => {
  const text = await openText()
  await openPopup(text.panel, comboboxNamed(text.typography(), 'Text case'))
  for (const name of ['Small caps', 'Forced small caps']) {
    const option = popupEntry('option', name)
    expect(
      option.getAttribute('aria-disabled') ?? option.getAttribute('data-disabled')
    ).not.toBeNull()
  }
})
