import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { at, canvasTextInput } from '#tests/helpers/components/canvas-view'
import { chooseOption, enterNumberField, pressKey } from '#tests/helpers/components/interact'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import {
  button,
  comboboxNamed,
  groupNamed,
  section,
  spinbutton
} from '#tests/helpers/components/query'
import { openTextCanvas, type TextCanvas } from '#tests/helpers/components/text-canvas'

// A face loaded for the text registers with the window's FontFace, which happy-dom lacks.
class UnloadableFontFace {
  load = () => Promise.reject(new Error('The window loads no fonts'))
}

beforeAll(async () => {
  Object.defineProperty(globalThis, 'FontFace', { configurable: true, value: UnloadableFontFace })
  await installLibraryDom()
})
afterAll(async () => {
  Reflect.deleteProperty(globalThis, 'FontFace')
  await uninstallDom()
})

let canvas: TextCanvas
afterEach(() => canvas.unmount())

/** "Hello World" at 18 selected on a canvas with the Design panel beside it. */
async function openHello() {
  canvas = await openTextCanvas(undefined, DesignPanel)
  const { store } = canvas
  const id = store.createShape('TEXT', 200, 200, 150, 30)
  store.graph.updateNode(id, { text: 'Hello World', fontSize: 18 })
  store.select([id])
  await canvas.settle()
  return {
    store,
    id,
    node: () => expectDefined(store.graph.getNode(id), 'text'),
    typography: () => section(document.body, 'Typography'),
    point: () => at(store, id, 75, 15)
  }
}

const pressed = (target: HTMLElement) => target.getAttribute('aria-pressed')

test('typography controls use compact labeled anatomy and align the text', async () => {
  const text = await openHello()
  const typography = text.typography()

  expect(button(typography, 'Font family')).toBeDefined()
  comboboxNamed(typography, 'Font weight')
  for (const name of ['Font size', 'Line height', 'Letter spacing']) spinbutton(typography, name)
  for (const name of ['Direction', 'Text case', 'Truncation']) comboboxNamed(typography, name)
  expect(typography.querySelector('[role=switch][aria-label="Standard ligatures"]')).not.toBeNull()

  const alignment = expectDefined(groupNamed(typography, 'Text alignment'), 'alignment group')
  expect(pressed(button(alignment, 'Align left'))).toBe('true')
  button(alignment, 'Align center horizontally').click()
  await canvas.settle()
  expect(pressed(button(alignment, 'Align center horizontally'))).toBe('true')
  expect(text.node().textAlignHorizontal).toBe('CENTER')
})

test('advanced typography controls update case, alignment, truncation, and features', async () => {
  const text = await openHello()
  const typography = text.typography()

  const vertical = expectDefined(
    groupNamed(typography, 'Vertical text alignment'),
    'vertical alignment group'
  )
  button(vertical, 'Align bottom').click()
  await canvas.settle()
  await chooseOption(canvas.typing, comboboxNamed(typography, 'Text case'), 'Uppercase')
  await chooseOption(canvas.typing, comboboxNamed(typography, 'Truncation'), 'Ending ellipsis')
  await enterNumberField(canvas.typing, spinbutton(typography, 'Maximum lines'), '2')
  typography.querySelector<HTMLElement>('[role=switch][aria-label="Standard ligatures"]')?.click()
  await canvas.settle()

  expect(text.node()).toMatchObject({
    textAlignVertical: 'BOTTOM',
    textCase: 'UPPER',
    textTruncation: 'ENDING',
    maxLines: 2
  })
  expect(text.node().fontFeatures).toContainEqual({ tag: 'LIGA', enabled: false })
})

test('the bold button toggles fontWeight to 700 then back to 400', async () => {
  const text = await openHello()
  const bold = () =>
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[role=toolbar][aria-label="Text formatting"] button'
      )
    ].find((element) => (element.getAttribute('aria-label') ?? '').startsWith('Bold'))
  text.store.updateNodeWithUndo(text.id, { fontWeight: 400 }, 'reset')
  await canvas.settle()

  // The weight is set once its face has loaded.
  expectDefined(bold(), 'bold button').click()
  await until(canvas.typing, () => text.node().fontWeight === 700, 'the text to turn bold')

  expectDefined(bold(), 'bold button').click()
  await until(canvas.typing, () => text.node().fontWeight === 400, 'the text to turn regular')
})

test('Mod+I while editing toggles italic', async () => {
  const text = await openHello()
  canvas.dblclick(text.point().x, text.point().y)
  await until(canvas.typing, () => text.store.state.editingTextId === text.id, 'the text to open')
  await canvas.settle()

  pressKey(canvasTextInput(), 'End')
  pressKey(canvasTextInput(), 'KeyI', { key: 'i', ctrlKey: true, metaKey: true })
  pressKey(canvasTextInput(), 'Escape')

  expect(text.node().italic).toBe(true)
})

test('Alt+ArrowRight word navigation stays in text edit mode', async () => {
  const text = await openHello()
  canvas.dblclick(text.point().x, text.point().y)
  await until(canvas.typing, () => text.store.state.editingTextId === text.id, 'the text to open')
  await canvas.settle()

  pressKey(canvasTextInput(), 'Home')
  pressKey(canvasTextInput(), 'ArrowRight', { altKey: true })

  expect(text.store.state.editingTextId).toBe(text.id)
  // The caret lands at the end of the first word, or at the start of the next, as the platform moves by words.
  expect([5, 6]).toContain(expectDefined(text.store.textEditor?.state, 'text editor state').cursor)
})
