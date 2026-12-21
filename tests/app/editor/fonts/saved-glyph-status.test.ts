import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import FontStatusBanner from '@/components/font-status/FontStatusBanner.vue'

import { createSavedGlyphLayerScene } from '#tests/helpers/canvas/saved-glyph-layer/scene'
import {
  canvasTextInput,
  pressInCanvasText,
  typeInCanvasText
} from '#tests/helpers/components/canvas-view'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import { openTextCanvas, type TextCanvas } from '#tests/helpers/components/text-canvas'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: TextCanvas
afterEach(() => canvas.unmount())

const tone = () =>
  document.querySelector('[data-test-id=font-status-banner]')?.getAttribute('data-tone')
const banner = () =>
  expectDefined(document.querySelector('[data-test-id=font-status-banner]'), 'banner')
const issues = () => document.querySelectorAll('[data-test-id=font-status-issue]')

test('a missing face its saved glyphs still draw reads as saved until the text is edited', async () => {
  canvas = await openTextCanvas(undefined, FontStatusBanner)
  const { store } = canvas
  const [first] = createSavedGlyphLayerScene(store.graph, store.state.currentPageId)
  const editedText = expectDefined(first, 'first text')
  await canvas.settle()
  expect(banner().getAttribute('data-tone')).toBe('info')

  store.select([editedText])
  store.startTextEditing(editedText)
  await canvas.settle()
  expect(banner().getAttribute('data-tone')).toBe('warning')
  store.commitTextEdit()
  await canvas.settle()
  expect(banner().getAttribute('data-tone')).toBe('info')

  store.startTextEditing(editedText)
  await canvas.settle()
  pressInCanvasText('End')
  typeInCanvasText('!')
  expect(canvasTextInput()).toBeDefined()
  store.commitTextEdit()
  await canvas.settle()
  // The face is looked for once the text is edited, and reads as missing when nothing has it.
  await until(canvas.typing, () => tone() === 'warning', 'the missing face to show')
  expect(banner().getAttribute('data-tone')).toBe('warning')
  const toggle = button(banner(), 'Show font issues')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  toggle.click()
  await canvas.settle()
  expect(button(banner(), 'Hide font issues').getAttribute('aria-expanded')).toBe('true')
  expect(issues()).toHaveLength(1)
})
