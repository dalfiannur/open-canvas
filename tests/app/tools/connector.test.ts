import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { colorToHex } from '@open-pencil/scene-graph/color'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import { chooseOption, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { comboboxNamed, section } from '#tests/helpers/components/query'
import {
  closeToolCanvases,
  openToolCanvas,
  ToolChrome,
  type ToolCanvas
} from '#tests/helpers/components/tool-canvas'
import { toolbarToolTestId } from '#tests/helpers/test-ids'

beforeAll(installCanvasDom)
afterAll(uninstallDom)
afterEach(closeToolCanvases)

const BOX_FILL = {
  type: 'SOLID' as const,
  color: { r: 0.85, g: 0.88, b: 0.95, a: 1 },
  opacity: 1,
  visible: true
}

/** Two boxes on the page for connectors to attach to, `A` left of `B`. */
async function setup() {
  const store = createEditorStore()
  const canvas = await openToolCanvas(store, ToolChrome)
  const box = (x: number, y: number) =>
    store.graph.createNode('RECTANGLE', store.state.currentPageId, {
      x,
      y,
      width: 200,
      height: 200,
      fills: [BOX_FILL]
    }).id
  const ids = { A: box(0, 0), B: box(500, 100) }
  store.clearSelection()
  await settleFully(canvas)
  return { store, canvas, ids }
}

/** The page's connectors, the last drawn last. */
function connectors(store: EditorStore) {
  return store.graph
    .getChildren(store.state.currentPageId)
    .filter((node) => node.type === 'CONNECTOR')
}

function lastConnector(store: EditorStore) {
  return expectDefined(connectors(store).at(-1), 'connector')
}

/** Draws a connector with the connector tool between two page points, and goes back to Move. */
function drawConnector(
  store: EditorStore,
  canvas: ToolCanvas,
  from: Vector = { x: 100, y: 100 },
  to: Vector = { x: 600, y: 200 }
) {
  store.setTool('CONNECTOR')
  canvas.dragBetween(from, to, 12)
  const drawn = lastConnector(store)
  canvas.press('KeyV')
  store.select([drawn.id])
  return drawn
}

/** A point on a connector's line, midway along its first piece, in page coordinates. */
function linePoint(store: EditorStore, id: string): Vector {
  const connector = expectDefined(store.graph.getNode(id), 'connector')
  const line = expectDefined(store.graph.getChildren(id)[0], 'connector line')
  const [a, b] = line.vectorNetwork?.vertices ?? []
  if (!a || !b) throw new Error(`No route for ${id}`)
  return {
    x: connector.x + line.x + (a.x + b.x) / 2,
    y: connector.y + line.y + (a.y + b.y) / 2
  }
}

test('the toolbar keeps the connector tool hidden', async () => {
  await setup()
  expect(document.querySelector('[data-test-id=toolbar]')).not.toBeNull()
  expect(document.querySelector(`[data-test-id=${toolbarToolTestId('CONNECTOR')}]`)).toBeNull()
})

test('the connector tool joins the layers a drag starts and ends on, and stays picked', async () => {
  const { store, canvas, ids } = await setup()
  store.setTool('CONNECTOR')
  canvas.dragBetween({ x: 100, y: 100 }, { x: 600, y: 200 }, 12)

  const connector = lastConnector(store)
  expect(connector.connectorStart).toMatchObject({ nodeId: ids.A, magnet: 'AUTO' })
  expect(connector.connectorEnd).toMatchObject({ nodeId: ids.B, magnet: 'AUTO' })
  expect(store.state.activeTool).toBe('CONNECTOR')
})

test('hovering a layer with the tool outlines it with its magnets', async () => {
  const { store, canvas, ids } = await setup()
  store.setTool('CONNECTOR')
  const at = canvas.point(30, 100)
  canvas.move(at.x, at.y)
  expect(store.state.connectorTarget).toEqual({ nodeId: ids.A, magnet: 'LEFT' })
})

test('a selected connector’s end drags to another layer', async () => {
  const { store, canvas, ids } = await setup()
  const drawn = drawConnector(store, canvas, { x: 100, y: 100 }, { x: 400, y: 450 })
  expect(drawn.connectorEnd?.nodeId).toBeNull()

  // The free end sits where the drag ended; its handle is dragged from there.
  const end = expectDefined(drawn.connectorEnd?.position, 'free end')
  canvas.dragBetween(end, { x: 600, y: 200 }, 12)
  expect(lastConnector(store).connectorEnd).toMatchObject({ nodeId: ids.B })
})

test('Escape while dragging a connector end puts it back', async () => {
  const { store, canvas } = await setup()
  const drawn = drawConnector(store, canvas, { x: 100, y: 100 }, { x: 400, y: 450 })
  const end = expectDefined(drawn.connectorEnd, 'free end')

  const from = canvas.point(end.position.x, end.position.y)
  canvas.move(from.x, from.y)
  canvas.down()
  const to = canvas.point(600, 200)
  canvas.glide(to, 8)
  canvas.press('Escape')
  canvas.up()
  expect(lastConnector(store).connectorEnd).toEqual(end)
})

test('Enter on a selected connector types its label', async () => {
  const { store, canvas } = await setup()
  drawConnector(store, canvas)
  canvas.press('Enter')
  await until(canvas, () => store.state.editingTextId !== null, 'the label to open')
  await canvas.type('Next')
  await canvas.pressText('Escape')
  const [, , label] = store.graph.getChildren(lastConnector(store).id)
  expect(label?.text).toBe('Next')
})

test('double-clicking a connector types its label', async () => {
  const { store, canvas } = await setup()
  const drawn = drawConnector(store, canvas)
  store.clearSelection()
  const point = linePoint(store, drawn.id)
  canvas.dblclickAt(point.x, point.y)
  await until(canvas, () => store.state.editingTextId !== null, 'the label to open')
  await canvas.type('Next')
  await canvas.pressText('Escape')
  const [, , label] = store.graph.getChildren(lastConnector(store).id)
  expect(label?.text).toBe('Next')
})

test('the Connector section sets the line type and end caps', async () => {
  const { store, canvas } = await setup()
  const drawn = drawConnector(store, canvas)
  await settleFully(canvas)
  const panel = section(document, 'Connector')

  await chooseOption(canvas, comboboxNamed(panel, 'Line'), 'Curved')
  await chooseOption(canvas, comboboxNamed(panel, 'End point'), 'Circle arrow')
  const node = expectDefined(store.graph.getNode(drawn.id), 'connector')
  expect({
    line: node.connectorLineType,
    startCap: node.connectorStartCap,
    endCap: node.connectorEndCap
  }).toEqual({ line: 'CURVED', startCap: 'NONE', endCap: 'CIRCLE_FILLED' })
})

test("the Connector section draws the line in FigJam's palette, thick, and dashed", async () => {
  const { store, canvas } = await setup()
  const drawn = drawConnector(store, canvas)
  await settleFully(canvas)
  const panel = section(document, 'Connector')
  const property = (name: string) =>
    expectDefined(panel.querySelector<HTMLElement>(`[data-property="${name}"]`), name)

  const colors = expectDefined(
    panel.querySelector<HTMLElement>('[role=radiogroup][aria-label=Color]'),
    'Color swatches'
  )
  const blue = expectDefined(
    [...colors.querySelectorAll<HTMLElement>('[role=radio]')].find(
      (element) => element.getAttribute('aria-label') === 'Blue'
    ),
    'Blue swatch'
  )
  pressMouse(blue)
  await settleFully(canvas)
  pressMouse(property('connector-dashed'))
  await settleFully(canvas)
  pressMouse(property('connector-thick'))
  await settleFully(canvas)

  expect(property('connector-thick').getAttribute('aria-pressed')).toBe('true')
  const [line] = store.graph.getChildren(drawn.id)
  const stroke = expectDefined(line?.strokes[0], 'line stroke')
  expect({
    color: colorToHex(stroke.color).toLowerCase(),
    weight: stroke.weight,
    dash: stroke.dashPattern ?? []
  }).toEqual({ color: '#3dadff', weight: 8, dash: [40, 24] })
})
