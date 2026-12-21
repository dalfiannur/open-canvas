import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { colorToHex } from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { boardStore } from '#tests/helpers/components/board'
import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import { maybeProperty, maybeSection } from '#tests/helpers/components/design-panel'
import { enterNumberField, openPopup, settleFully } from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { popupEntry } from '#tests/helpers/components/query'
import {
  closeToolCanvases,
  openToolCanvas,
  showHiddenTools,
  ToolChrome,
  type ToolCanvas
} from '#tests/helpers/components/tool-canvas'
import { toolbarToolTestId } from '#tests/helpers/test-ids'

beforeAll(installCanvasDom)
afterAll(uninstallDom)
afterEach(closeToolCanvases)

const TOOL = `[data-test-id=${toolbarToolTestId('SHAPE_WITH_TEXT')}]`

async function setup(store: EditorStore = createEditorStore()) {
  const canvas = await openToolCanvas(store, ToolChrome)
  await settleFully(canvas)
  return { store, canvas }
}

/** A paint's colour as the `#rrggbb` the specs compare; a paint the shape lacks reads as none. */
function hex(color: Color | undefined): string {
  return color ? colorToHex(color).toLowerCase() : ''
}

/** The page's shapes with text, the last placed last, with their label. */
function shapes(store: EditorStore) {
  return store.graph
    .getChildren(store.state.currentPageId)
    .filter((node) => node.type === 'SHAPE_WITH_TEXT')
    .map((node) => {
      const [label] = store.graph.getChildren(node.id)
      return {
        id: node.id,
        name: node.name,
        kind: node.shapeWithTextType,
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
        fill: hex(node.fills.at(0)?.color),
        stroke: hex(node.strokes.at(0)?.color),
        strokeWeight: node.strokes.at(0)?.weight ?? 0,
        truncates: node.shapeTruncates,
        label: label
          ? { text: label.text, fontSize: label.fontSize, truncation: label.textTruncation }
          : null
      }
    })
}

function lastShape(store: EditorStore) {
  return expectDefined(shapes(store).at(-1), 'shape with text')
}

/** Opens the shape tool's kinds from the toolbar and picks one by its name. */
async function pickKind(canvas: ToolCanvas, name: string) {
  const button = expectDefined(document.querySelector<HTMLElement>(TOOL), 'shape tool button')
  await openPopup(canvas, button)
  chooseListed(name)
  await settleFully(canvas)
}

/** Picks an option of the open kind picker as a mouse does. */
function chooseListed(name: string) {
  const option = popupEntry('option', name)
  const init = { button: 0, bubbles: true, cancelable: true, pointerType: 'mouse' }
  for (const type of ['pointerdown', 'pointerup', 'click'])
    option.dispatchEvent(new PointerEvent(type, init))
}

test('the toolbar keeps the shape tool hidden', async () => {
  await setup()
  expect(document.querySelector('[data-test-id=toolbar]')).not.toBeNull()
  expect(document.querySelector(TOOL)).toBeNull()
})

test('a picked kind is placed by a click, as FigJam places it, with its label to type into', async () => {
  showHiddenTools()
  const { store, canvas } = await setup()
  await pickKind(canvas, 'Diamond')
  expect(store.state.activeTool).toBe('SHAPE_WITH_TEXT')
  canvas.clickAt(300, 200)

  const placed = lastShape(store)
  expect(placed).toMatchObject({
    kind: 'DIAMOND',
    x: 300,
    y: 200,
    width: 176,
    height: 176,
    fill: '#ffffff',
    stroke: '#757575',
    strokeWeight: 4,
    label: { text: '', fontSize: 16 }
  })
  expect(store.state.activeTool).toBe('SELECT')
  expect([...store.state.selectedIds]).toEqual([placed.id])
  expect(store.state.editingTextId).not.toBeNull()

  await canvas.type('Valid?')
  await canvas.pressText('Escape')
  expect(lastShape(store)).toMatchObject({ name: 'Valid?', label: { text: 'Valid?' } })
})

test('the tool keeps the kind picked last, and a drag draws the shape as large as the drag', async () => {
  showHiddenTools()
  const { store, canvas } = await setup()
  await pickKind(canvas, 'Cylinder')
  canvas.clickAt(100, 100)
  await canvas.pressText('Escape')
  canvas.press('Escape')
  const before = shapes(store).length

  const button = expectDefined(document.querySelector<HTMLElement>(TOOL), 'shape tool button')
  await openPopup(canvas, button)
  expect(popupEntry('option', 'Cylinder').getAttribute('data-selected')).toBe('true')
  chooseListed('Cylinder')
  await settleFully(canvas)
  canvas.dragBetween({ x: 400, y: 100 }, { x: 640, y: 260 }, 6)
  expect(lastShape(store)).toMatchObject({
    kind: 'ENG_DATABASE',
    x: 400,
    y: 100,
    width: 240,
    height: 160
  })
  await canvas.pressText('Escape')
  // Drawing it was one step.
  canvas.pressMod('KeyZ')
  expect(shapes(store)).toHaveLength(before)
})

// FigJam: on a board R arms a square, whatever kind the Shapes panel picked last.
test('R on a board arms a square shape, not the kind picked last', async () => {
  const { store, canvas } = await setup(await boardStore())
  store.setShapeWithTextKind('ENG_DATABASE')
  canvas.press('KeyR')
  canvas.clickAt(400, 200)
  await canvas.pressText('Escape')
  expect(lastShape(store).kind).toBe('SQUARE')
})

test("a shape's panel keeps to FigJam's choices, without free-form typography or corners", async () => {
  const { store, canvas } = await setup()
  store.setShapeWithTextKind('SQUARE')
  store.setTool('SHAPE_WITH_TEXT')
  canvas.clickAt(200, 200)
  await canvas.type('Ship it')
  await canvas.pressText('Escape')
  await settleFully(canvas)

  expect(maybeSection(document, 'Shape')).not.toBeNull()
  for (const name of ['Typography', 'Appearance', 'Fill', 'Stroke', 'Effects']) {
    expect(maybeSection(document, name)).toBeNull()
  }
  expect(maybeProperty(document, 'cornerRadius')).toBeNull()
})

test('a shape whose height was set keeps it, and cuts a long label off with "…"', async () => {
  const { store, canvas } = await setup()
  store.setShapeWithTextKind('SQUARE')
  store.setTool('SHAPE_WITH_TEXT')
  canvas.clickAt(200, 200)
  await canvas.pressText('Escape')
  await settleFully(canvas)

  const height = expectDefined(maybeProperty(document, 'height'), 'height field')
  await enterNumberField(canvas, height, '100')
  expect(lastShape(store)).toMatchObject({ height: 100, truncates: true })

  canvas.press('Enter')
  await until(canvas, () => store.state.editingTextId !== null, 'the label to open')
  await canvas.type('A label far too long for a shape only one hundred pixels tall')
  await canvas.pressText('Escape')
  const shape = lastShape(store)
  expect(shape).toMatchObject({ width: 176, height: 100 })
  expect(shape.label?.truncation).toBe('ENDING')
})
