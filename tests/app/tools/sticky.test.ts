import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { colorToHex } from '@open-pencil/scene-graph/color'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { addStickyNotes, menuChoice } from '#tests/helpers/components/board'
import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import { maybeProperty, maybeSection } from '#tests/helpers/components/design-panel'
import { chooseOption, pressMouse, settleFully } from '#tests/helpers/components/interact'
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

const YELLOW = { r: 1, g: 226 / 255, b: 153 / 255, a: 1 }

async function setup() {
  const store = createEditorStore()
  const canvas = await openToolCanvas(store, ToolChrome)
  return { store, canvas }
}

/** The page's sticky notes, the last placed last, with the parts the specs read. */
function notes(store: EditorStore) {
  return store.graph
    .getChildren(store.state.currentPageId)
    .filter((node) => node.type === 'STICKY')
    .map((node) => {
      const [body, author] = store.graph.getChildren(node.id)
      return {
        id: node.id,
        name: node.name,
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
        fill: colorToHex(node.fills[0]?.color ?? { r: 0, g: 0, b: 0, a: 1 }).toLowerCase(),
        body: { text: body?.text, fontSize: body?.fontSize },
        author: { text: author?.text, visible: author?.visible }
      }
    })
}

function lastNote(store: EditorStore) {
  return expectDefined(notes(store).at(-1), 'sticky note')
}

/** Arms the sticky tool, which the toolbar keeps hidden until it is shown from Customize. */
function pickSticky(store: EditorStore) {
  store.setTool('STICKY')
}

/** Presses with the sticky tool at `from` and moves to `to`, both page points, holding the button. */
function pressAndDrag(canvas: ToolCanvas, from: Vector, to: Vector) {
  const start = canvas.point(from.x, from.y)
  canvas.move(start.x, start.y)
  canvas.down()
  canvas.glide(canvas.point(to.x, to.y), 6)
}

test('the toolbar keeps the sticky tool hidden, and S does not pick it', async () => {
  const { store, canvas } = await setup()
  await settleFully(canvas)
  expect(document.querySelector('[data-test-id=toolbar]')).not.toBeNull()
  expect(document.querySelector(`[data-test-id=${toolbarToolTestId('STICKY')}]`)).toBeNull()

  canvas.press('KeyS')
  expect(store.state.activeTool).toBe('SELECT')
})

test('a click with the sticky tool places a note with its corner there, to type into', async () => {
  const { store, canvas } = await setup()
  pickSticky(store)
  canvas.clickAt(300, 200)

  const placed = lastNote(store)
  expect(placed).toMatchObject({ x: 300, y: 200, width: 240, height: 240, body: { text: '' } })
  expect([...store.state.selectedIds]).toEqual([placed.id])
  expect(store.state.editingTextId).not.toBeNull()

  await canvas.type('Hello sticky')
  await canvas.pressText('Escape')
  expect(lastNote(store)).toMatchObject({ name: 'Hello sticky', body: { text: 'Hello sticky' } })
  expect(store.state.activeTool).toBe('SELECT')
  expect([...store.state.selectedIds]).toEqual([placed.id])
  expect(store.state.editingTextId).toBeNull()
})

test('the sticky tool draws a note as a frame is drawn, growing with the drag', async () => {
  const { store, canvas } = await setup()
  pickSticky(store)
  pressAndDrag(canvas, { x: 300, y: 200 }, { x: 420, y: 260 })
  // While the button is held, the note is already there, as large as the drag.
  expect(notes(store)).toHaveLength(1)
  expect(lastNote(store)).toMatchObject({ x: 300, y: 200, width: 120, height: 120 })

  canvas.up()
  // Its text scales with it, as a note keeps its shape.
  expect(lastNote(store)).toMatchObject({
    x: 300,
    y: 200,
    width: 120,
    height: 120,
    body: { fontSize: 8 }
  })
  expect(store.state.editingTextId).not.toBeNull()
  await canvas.pressText('Escape')
  // Drawing it was one step.
  canvas.pressMod('KeyZ')
  expect(notes(store)).toHaveLength(0)
})

test('a note drawn up and to the left grows from the press that way', async () => {
  const { store, canvas } = await setup()
  pickSticky(store)
  pressAndDrag(canvas, { x: 600, y: 500 }, { x: 420, y: 440 })
  canvas.up()
  expect(lastNote(store)).toMatchObject({ x: 420, y: 320, width: 180, height: 180 })
})

test('Escape while drawing a note leaves no note', async () => {
  const { store, canvas } = await setup()
  pickSticky(store)
  pressAndDrag(canvas, { x: 300, y: 200 }, { x: 400, y: 300 })
  canvas.press('Escape')
  canvas.up()
  expect(notes(store)).toHaveLength(0)
})

test('the Sticky note section recolours a note, sizes its text, and hides its author', async () => {
  const { store, canvas } = await setup()
  addStickyNotes(store, [{ x: 300, y: 200, text: 'Panel', author: 'Ada' }])
  canvas.clickAt(300, 200)
  await settleFully(canvas)
  const panel = section(document, 'Sticky note')

  pressMouse(menuChoice(panel, 'radio', 'Yellow'))
  await settleFully(canvas)
  expect(lastNote(store).fill).toBe('#ffe299')

  await chooseOption(canvas, comboboxNamed(panel, 'Text size'), 'Large')
  expect(lastNote(store).body.fontSize).toBe(40)

  const author = expectDefined(
    [...panel.querySelectorAll<HTMLElement>('[role=switch]')].find(
      (element) => element.getAttribute('aria-label') === 'Show author'
    ),
    'Show author switch'
  )
  pressMouse(author)
  await settleFully(canvas)
  expect(lastNote(store).author.visible).toBe(false)
})

// Figma keeps a note upright and gives it no strokes or effects: its shadow is part of the note.
// A note keeps FigJam's fixed choices, which its Sticky note section offers; free-form styling
// would make notes FigJam itself cannot make.
test("a note's panel keeps to FigJam's choices: no free-form fill, appearance, stroke, or effects", async () => {
  const { store, canvas } = await setup()
  addStickyNotes(store, [{ x: 300, y: 200, text: 'Upright' }])
  canvas.clickAt(300, 200)
  await settleFully(canvas)

  expect(maybeSection(document, 'Sticky note')).not.toBeNull()
  expect(maybeProperty(document, 'x')).not.toBeNull()
  expect(maybeProperty(document, 'rotation')).toBeNull()
  for (const name of ['Fill', 'Appearance', 'Stroke', 'Effects']) {
    expect(maybeSection(document, name)).toBeNull()
  }
})

test('a note selected with a rectangle offers no free-form styling either', async () => {
  const { store, canvas } = await setup()
  addStickyNotes(store, [{ x: 150, y: 150, text: 'One' }])
  const from = canvas.point(550, 100)
  canvas.draw('KeyR', from.x, from.y, 100, 100)
  canvas.hold('Shift')
  canvas.clickAt(150, 150)
  canvas.release('Shift')
  await settleFully(canvas)

  expect(store.state.selectedIds.size).toBe(2)
  expect(document.querySelector('[data-test-id=design-panel-multi]')).not.toBeNull()
  for (const name of ['Fill', 'Stroke', 'Effects']) {
    expect(maybeSection(document, name)).toBeNull()
  }
})

test('the sticky tool places notes in the colour picked last', async () => {
  const { store, canvas } = await setup()
  addStickyNotes(store, [{ x: 150, y: 150, text: 'First' }])
  canvas.clickAt(150, 150)
  await settleFully(canvas)
  pressMouse(menuChoice(section(document, 'Sticky note'), 'radio', 'Yellow'))
  await settleFully(canvas)

  pickSticky(store)
  canvas.clickAt(600, 150)
  expect(lastNote(store).fill).toBe('#ffe299')
})

test('double-clicking a note edits its body with all of it selected', async () => {
  const { store, canvas } = await setup()
  addStickyNotes(store, [{ x: 300, y: 200, text: 'Draft', color: YELLOW }])
  canvas.dblclickAt(300, 200)
  expect(store.state.editingTextId).not.toBeNull()

  await canvas.type('Replaced')
  await canvas.pressText('Escape')
  const edited = lastNote(store)
  expect(edited).toMatchObject({ body: { text: 'Replaced' }, name: 'Replaced' })
  expect([...store.state.selectedIds]).toEqual([edited.id])
})

test("dragging a note's side makes it wide, and back square, as in FigJam", async () => {
  const { store, canvas } = await setup()
  addStickyNotes(store, [{ x: 300, y: 200, text: 'Wide' }])
  canvas.clickAt(300, 200)
  // The note spans 180 to 420 across, centred on 200 down.
  const edge = canvas.point(420, 200)
  canvas.drag(edge, { x: edge.x + 150, y: edge.y })
  expect(lastNote(store).width).toBe(416)
  canvas.drag({ x: edge.x + 176, y: edge.y }, { x: edge.x - 20, y: edge.y })
  expect(lastNote(store).width).toBe(240)
})
