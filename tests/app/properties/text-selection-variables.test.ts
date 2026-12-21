import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { StyleRun } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import { createSelectionStyleScene } from '#tests/helpers/canvas/text-selection/scene'
import { at, canvasTextInput } from '#tests/helpers/components/canvas-view'
import { chooseOption, pressKey, wait } from '#tests/helpers/components/interact'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import {
  button,
  comboboxNamed,
  dialogNamed,
  optionMatching,
  section
} from '#tests/helpers/components/query'
import { openTextCanvas, type TextCanvas } from '#tests/helpers/components/text-canvas'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: TextCanvas
afterEach(() => canvas.unmount())

/** "Hello world" edited with "world" selected by the keyboard, as a person selects it. */
async function selectWorld() {
  canvas = await openTextCanvas(createEditorStore(), DesignPanel)
  const { store } = canvas
  const id = createSelectionStyleScene(store.graph, store.state.currentPageId)
  store.select([id])
  const point = at(store, id, 60, 15)
  canvas.dblclick(point.x, point.y)
  await until(canvas.typing, () => store.state.editingTextId === id, 'the text to be edited')
  await canvas.settle()
  pressKey(canvasTextInput(), 'End')
  for (let step = 0; step < 5; step++) pressKey(canvasTextInput(), 'ArrowLeft', { shiftKey: true })
  await canvas.settle()
  const node = () => expectDefined(store.graph.getNode(id), 'text')
  return {
    runs: (): StyleRun[] => node().styleRuns,
    layer: () => ({ boundVariables: node().boundVariables, textStyleId: node().textStyleId })
  }
}

test('a colour variable applied to selected words colours only them', async () => {
  const text = await selectWorld()

  const fill = section(document.body, 'Fill')
  button(fill, 'Apply variable').click()
  await canvas.settle()
  await wait(20)
  const dialog = expectDefined(dialogNamed('Apply variable'), 'variable picker')
  optionMatching(dialog, /Accent/).click()
  await canvas.settle()

  expect(text.runs()).toMatchObject([{ start: 6, length: 5 }])
  expect(Object.keys(text.runs()[0]?.style.boundVariables ?? {})).toEqual(['fills/0/color'])
  expect(text.layer()).toMatchObject({ boundVariables: {} })
  // The panel shows the selection bound to the variable.
  expect(fill.textContent).toContain('Accent')
})

test('a text style applied to selected words styles only them', async () => {
  const text = await selectWorld()

  const typography = section(document.body, 'Typography')
  await chooseOption(canvas.typing, comboboxNamed(typography, 'Text style'), 'Heading')

  expect(text.runs()).toMatchObject([
    { start: 6, length: 5, style: { textStyleId: 'style:heading', fontSize: 28 } }
  ])
  expect(text.layer()).toMatchObject({ textStyleId: null })
})
