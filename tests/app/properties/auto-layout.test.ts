import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { counterAxisSpacingOf } from '@open-pencil/scene-graph/layout'
import { expectDefined } from '@open-pencil/test-support/assert'
import { messageDefaults } from '@open-pencil/vue/i18n'

import DesignPanel from '@/components/DesignPanel.vue'

import { scrubNumberField, sectionNames, testIdIn } from '#tests/helpers/components/auto-layout'
import { mountCanvasInput, type CanvasInput } from '#tests/helpers/components/canvas-input'
import {
  chooseOption,
  enterNumberField,
  openNumberField,
  pressKey,
  typeIntoInput
} from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, comboboxNamed, propertyField, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
let input: CanvasInput | undefined
afterEach(() => {
  input?.unmount()
  input = undefined
  mounted?.unmount()
  mounted = undefined
})

/** Two rectangles side by side, wrapped in an auto layout frame, with the Design panel over it. */
async function wrapped() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const first = store.createShape('RECTANGLE', 100, 100, 60, 60)
  const second = store.createShape('RECTANGLE', 220, 100, 60, 60)
  store.select([first, second])
  const frameId = expectDefined(store.wrapInAutoLayout(), 'wrapper')
  await panel.settle()
  const frame = () => expectDefined(store.graph.getNode(frameId), 'frame')
  const select = async (id: string) => {
    store.select([id])
    await panel.settle()
  }
  const click = async (target: HTMLElement) => {
    target.click()
    await panel.settle()
  }
  /** The column of the e2e journey: what most cases start from. */
  const vertical = async () => {
    await click(button(section(panel.root, 'Auto layout'), 'Vertical layout'))
  }
  return { panel, store, frameId, frame, select, click, vertical, first, second }
}

test('Shift+A wraps the selection in an auto layout frame', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  // The rectangles are drawn and selected as a person does, and Shift+A is the key's own.
  input = await mountCanvasInput(store)
  input.draw('KeyR', 100, 100, 60, 60)
  input.draw('KeyR', 220, 100, 60, 60)
  input.pressMod('KeyA')
  input.press('KeyA', { key: 'A', shiftKey: true })
  await panel.settle()

  const [selected] = store.getSelectedNodes()
  expect(store.state.selectedIds.size).toBe(1)
  const node = expectDefined(selected, 'selected node')
  expect(node.type).toBe('FRAME')
  expect(node.layoutMode).not.toBe('NONE')
  expect(node.childIds.length).toBe(2)
  expect(sectionNames(panel.root)).toContain('Auto layout')
  expect(sectionNames(panel.root)).not.toContain('Layout')
})

test('direction controls switch between vertical grid and horizontal layout', async () => {
  const { panel, frame, click } = await wrapped()
  const layout = () => section(panel.root, 'Auto layout')

  await click(button(layout(), 'Vertical layout'))
  expect(frame().layoutMode).toBe('VERTICAL')

  await click(button(layout(), 'Grid layout'))
  expect(frame().layoutMode).toBe('GRID')

  await click(button(layout(), 'Horizontal layout'))
  expect(frame().layoutMode).toBe('HORIZONTAL')

  await click(button(layout(), 'Vertical layout'))
  await chooseOption(panel, comboboxNamed(propertyField(panel.root, 'width'), 'Width'), 'Hug')
  expect(frame().layoutMode).toBe('VERTICAL')
})

test('gap NumberField sets itemSpacing', async () => {
  const { panel, frame, vertical } = await wrapped()
  await vertical()
  const initialSpacing = frame().itemSpacing

  await scrubNumberField(panel, testIdIn(panel.root, 'layout-gap-input'), 40)

  expect(frame().itemSpacing).toBeGreaterThan(initialSpacing + 5)
})

test('gap menu sets auto space-between alignment', async () => {
  const { panel, frame, vertical } = await wrapped()
  await vertical()
  const grid = () => testIdIn(panel.root, 'layout-alignment-grid').querySelectorAll('button')

  await chooseOption(panel, testIdIn(panel.root, 'layout-gap-menu'), 'Auto')
  expect(frame().primaryAxisAlign).toBe('SPACE_BETWEEN')
  expect(grid()).toHaveLength(9)

  await chooseOption(
    panel,
    testIdIn(panel.root, 'layout-gap-menu'),
    String(Math.round(frame().itemSpacing))
  )
  expect(frame().primaryAxisAlign).toBe('MIN')
  expect(grid()).toHaveLength(9)
})

test('wrap mode exposes cross-axis gap control', async () => {
  const { panel, frame, vertical, click } = await wrapped()
  await vertical()

  await click(button(section(panel.root, 'Auto layout'), 'Wrap layout'))

  const initialSpacing = counterAxisSpacingOf(frame())
  await scrubNumberField(panel, testIdIn(panel.root, 'layout-cross-gap-input'), 40)

  expect(frame().layoutWrap).toBe('WRAP')
  expect(counterAxisSpacingOf(frame())).toBeGreaterThan(initialSpacing + 5)
})

test('padding controls set horizontal and vertical padding pairs', async () => {
  const { panel, frame, vertical } = await wrapped()
  await vertical()

  await enterNumberField(panel, testIdIn(panel.root, 'layout-horizontal-padding-input'), '24')
  await enterNumberField(panel, testIdIn(panel.root, 'layout-vertical-padding-input'), '16')

  expect(frame()).toMatchObject({
    paddingTop: 16,
    paddingRight: 24,
    paddingBottom: 16,
    paddingLeft: 24
  })
})

test('padding fields are named by the padding they set', async () => {
  const { panel, vertical, click } = await wrapped()
  await vertical()

  const { panels } = messageDefaults
  const layout = () => section(panel.root, 'Auto layout')
  const name = (property: string) =>
    layout()
      .querySelector(`[role="spinbutton"][data-property="${property}"]`)
      ?.getAttribute('aria-label')
  expect(name('paddingLeft')).toBe(panels.horizontalPadding)
  expect(name('paddingTop')).toBe(panels.verticalPadding)
  await click(button(layout(), panels.individualPadding))
  expect(name('paddingTop')).toBe(panels.topPadding)
  expect(name('paddingRight')).toBe(panels.rightPadding)
  expect(name('paddingBottom')).toBe(panels.bottomPadding)
  expect(name('paddingLeft')).toBe(panels.leftPadding)
})

test('size dropdown adds and removes min width', async () => {
  const { panel, frame, vertical } = await wrapped()
  await vertical()
  const width = () => comboboxNamed(propertyField(panel.root, 'width'), 'Width')
  const minWidth = () =>
    section(panel.root, 'Auto layout').querySelector('[data-property="minWidth"]')

  const widthBefore = Math.round(frame().width)

  await chooseOption(panel, width(), 'Add min width')
  // The layout holds the frame at its minimum, so the width alone cannot tell where it started.
  expect(frame().minWidth).toBe(Math.round(frame().width))
  expect(frame().minWidth).toBe(widthBefore)
  expect(minWidth()).not.toBeNull()

  await chooseOption(panel, width(), 'Remove min width')
  expect(frame().minWidth).toBeNull()
  expect(minWidth()).toBeNull()
})

test('editing a Hug width switches to Fixed in one reversible interaction', async () => {
  const { panel, store, frame, vertical } = await wrapped()
  await vertical()
  const widthField = () => propertyField(panel.root, 'width')

  await chooseOption(panel, comboboxNamed(widthField(), 'Width'), 'Hug')
  const before = { ...frame() }
  expect(before.counterAxisSizing).toBe('HUG')

  const opened = await openNumberField(panel, widthField())
  pressKey(opened, 'Escape')
  await panel.settle()
  expect(frame().counterAxisSizing).toBe('HUG')

  const input = await openNumberField(panel, widthField())
  typeIntoInput(input, String(Math.round(before.width + 40)))
  pressKey(input, 'Escape')
  await panel.settle()
  expect(frame().counterAxisSizing).toBe('HUG')
  expect(frame().width).toBeCloseTo(before.width)

  await enterNumberField(panel, widthField(), String(Math.round(before.width + 40)))
  expect(frame().counterAxisSizing).toBe('FIXED')
  expect(frame().width).toBe(Math.round(before.width + 40))

  store.undoAction()
  await panel.settle()
  expect(frame().counterAxisSizing).toBe('HUG')
  expect(frame().width).toBeCloseTo(before.width)
})

test('editing a Fill height switches to Fixed in one undo step', async () => {
  const { panel, store, frame, first, select, vertical } = await wrapped()
  await vertical()
  await select(first)
  const child = () => expectDefined(store.graph.getNode(first), 'child')
  // Fill is stored on the child: grow along a column, stretch across a row.
  const fillsHeight = (node: { layoutGrow: number; layoutAlignSelf: string }) =>
    frame().layoutMode === 'VERTICAL' ? node.layoutGrow > 0 : node.layoutAlignSelf === 'STRETCH'
  const heightField = () => propertyField(panel.root, 'height')

  await chooseOption(panel, comboboxNamed(heightField(), 'Height'), 'Fill')
  const before = { ...child() }
  expect(fillsHeight(before)).toBe(true)

  await enterNumberField(panel, heightField(), String(Math.round(before.height + 30)))
  expect(fillsHeight(child())).toBe(false)
  expect(child().height).toBe(Math.round(before.height + 30))

  store.undoAction()
  await panel.settle()
  expect(fillsHeight(child())).toBe(true)
  expect(child().height).toBeCloseTo(before.height)
})

test('alignment grid center sets CENTER alignment', async () => {
  const { panel, frame, vertical, click } = await wrapped()
  await vertical()

  const cell = () => testIdIn(panel.root, 'layout-alignment-grid').querySelectorAll('button')[4]
  await click(expectDefined(cell(), 'centre cell'))

  expect(cell()?.getAttribute('data-active')).toBe('true')
  expect(frame()).toMatchObject({ primaryAxisAlign: 'CENTER', counterAxisAlign: 'CENTER' })
})

test('Freeform disables auto layout and a flow option restores it', async () => {
  const { panel, frame, vertical, click } = await wrapped()
  await vertical()

  await click(button(section(panel.root, 'Auto layout'), 'Freeform'))

  expect(frame().layoutMode).toBe('NONE')
  const layout = section(panel.root, 'Layout')
  expect(button(layout, 'Add auto layout').getAttribute('data-state')).toBe('off')
  expect(
    [...layout.querySelectorAll('label')].some((label) => label.textContent?.trim() === 'Flow')
  ).toBe(true)
  // A native checkbox named by the label around it.
  const clip = [...layout.querySelectorAll('label')].find(
    (label) => label.textContent?.trim() === messageDefaults.panels.clipContent
  )
  expect(clip?.querySelector('input[type=checkbox]')).not.toBeNull()
  expect(button(layout, 'Freeform').getAttribute('data-state')).toBe('on')
  expect(sectionNames(panel.root)).not.toContain('Auto layout')

  await click(button(layout, 'Vertical layout'))
  expect(frame().layoutMode).toBe('VERTICAL')
  const autoLayout = section(panel.root, 'Auto layout')
  expect(button(autoLayout, 'Remove auto layout').getAttribute('data-state')).toBe('on')
  expect(sectionNames(panel.root)).not.toContain('Layout')
})
