import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createSecondFrame } from '#tests/helpers/canvas/motion/scene'
import { closeCanvases, installCanvasDom } from '#tests/helpers/components/canvas-input'
import { show } from '#tests/helpers/components/canvas-view'
import { maybeProperty } from '#tests/helpers/components/design-panel'
import { enterNumberField, pressKey, settleFully, wait } from '#tests/helpers/components/interact'
import {
  keyframesOf,
  keyframeTimes,
  leaveMotion,
  openMotion,
  press,
  type OpenMotion,
  sizeTimelineTree,
  timelineRows
} from '#tests/helpers/components/motion-timeline'
import { uninstallDom } from '#tests/helpers/components/mount'

let restoreSizes: () => void
beforeAll(async () => {
  await installCanvasDom()
  restoreSizes = sizeTimelineTree()
})
afterAll(async () => {
  restoreSizes()
  await uninstallDom()
})
afterEach(async () => {
  closeCanvases()
  await wait(30)
})

const byTestId = (id: string) =>
  expectDefined(document.querySelector<HTMLElement>(`[data-test-id=${id}]`), id)
const maybeTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id=${id}]`)
const row = (index: number) => expectDefined(timelineRows()[index], `row ${index}`)
const within = (root: ParentNode, selector: string) =>
  expectDefined(root.querySelector<HTMLElement>(selector), selector)

/** The rows run: the dot and its preset, then the card, its Position X and its Opacity. */
const POSITION_X = 3
const OPACITY = 4

test('Motion opens the timeline of the selected frame at its start', async () => {
  const { store } = await openMotion()
  await wait(30)

  // The dot and its preset, then the card and its two keyed fields.
  expect(timelineRows()).toHaveLength(5)
  expect(row(0).getAttribute('aria-level')).toBe('1')
  expect(row(1).getAttribute('aria-level')).toBe('2')
  expect(store.state.motionPlayhead?.time).toBe(0)
})

test('the playhead steps a frame per arrow key and leaves the selection where it is', async () => {
  const { store, canvas, animated } = await openMotion()
  store.select([animated.card])
  await settleFully(canvas)
  const before = store.graph.getNode(animated.card)?.x
  const playhead = byTestId('motion-timeline-playhead')

  playhead.focus()
  pressKey(playhead, 'Home')
  // A key at a time: each reads the playhead where the one before left it.
  for (let step = 0; step < 6; step++) {
    await canvas.settle()
    pressKey(playhead, 'ArrowRight')
  }
  await settleFully(canvas)

  expect(store.state.motionPlayhead?.time).toBeCloseTo(0.1)
  expect(store.graph.getNode(animated.card)?.x).toBe(before)
  expect(byTestId('motion-timeline-timecode').textContent).toContain('00:00:100')
})

test('a layer folds and unfolds from the keyboard', async () => {
  const { canvas } = await openMotion()
  await wait(30)

  pressKey(row(0), 'ArrowLeft')
  await settleFully(canvas)
  expect(timelineRows()).toHaveLength(4)
  pressKey(row(0), 'ArrowRight')
  await settleFully(canvas)
  expect(timelineRows()).toHaveLength(5)
})

test('the stretch between two keyframes opens its easing in the Motion tab', async () => {
  const { canvas } = await openMotion()
  await wait(30)

  within(row(POSITION_X), '[data-slot=segment]').click()
  await settleFully(canvas)

  expect(maybeTestId('motion-keyframe-easing')).not.toBeNull()
})

test("a preset's bar opens its timing in the Motion tab and selects its layer", async () => {
  const { store, canvas, animated } = await openMotion()
  await wait(30)

  press(within(row(1), '[data-slot=preset]')).release()
  await settleFully(canvas)

  expect(maybeTestId('motion-preset-delay')).not.toBeNull()
  expect([...store.state.selectedIds]).toEqual([animated.dot])
})

test('a keyframe drags to a new time, as one undo step, and never past its neighbours', async () => {
  const { store, animated } = await openMotion()
  await wait(30)
  const times = () => keyframeTimes(store, animated.card, 'motion/translationX') ?? []
  // The card's Position X row, its keyframe at 0.6 s.
  const keyframe = expectDefined(keyframesOf(row(POSITION_X))[1], 'keyframe')

  const first = press(keyframe)
  first.moveTo(60)
  first.release()
  const moved = times()[1] ?? 0
  expect(moved).toBeGreaterThan(0.6)
  expect(moved).toBeLessThan(1.4)

  const second = press(keyframe)
  second.moveTo(2000)
  second.release()
  expect(times()[1]).toBeLessThan(times()[2] ?? 0)

  store.undo.undo()
  expect(times()[1]).toBe(moved)
})

test("a preset's bar moves along the timeline", async () => {
  const { store, animated } = await openMotion()
  await wait(30)

  const drag = press(within(row(1), '[data-slot=preset]'))
  drag.moveTo(40)
  drag.release()

  const [moved] = store.graph.getNode(animated.dot)?.motionPresets ?? []
  expect(moved?.offset).toBeGreaterThan(0.4)
  expect(moved?.settings.duration).toBe(0.8)
})

/** Keys the card's rotation at the playhead, 1 s in, from the Motion tab's field. */
async function keyRotation(openedMotion: OpenMotion, rotation = '45') {
  const { store, canvas, animated } = openedMotion
  store.select([animated.card])
  store.setMotionPlayhead(animated.frame, 1)
  await settleFully(canvas)
  await enterNumberField(
    canvas,
    expectDefined(maybeProperty(byTestId('motion-panel'), 'rotation'), 'rotation field'),
    rotation
  )
}

test('a field changed in the Motion tab keys it at the playhead', async () => {
  const opened = await openMotion()
  await wait(30)

  await keyRotation(opened)

  // From the card's keyframe before the playhead, its opacity at 0.8 s, to the playhead.
  expect(keyframeTimes(opened.store, opened.animated.card, 'motion/rotation')).toEqual([0.8, 1])
  expect(byTestId('motion-panel').querySelectorAll('[data-key=on]')).toHaveLength(1)
})

/**
 * Keys the card's rotation at the playhead and presses on that keyframe in the timeline, where
 * the pointer stays down. Returns where it is and the times keyed.
 */
async function holdNewKeyframe() {
  const opened = await openMotion()
  await wait(30)
  await keyRotation(opened)
  const { store, animated } = opened
  const rotation = () => keyframeTimes(store, animated.card, 'motion/rotation')
  const keyed = rotation()
  const key = within(byTestId('motion-panel'), '[data-key=on]')
  key.focus()
  // The card's Rotation row, under the dot's preset of the same name.
  const rows = timelineRows().filter((candidate) => candidate.textContent?.includes('Rotation'))
  const keyframe = expectDefined(
    keyframesOf(expectDefined(rows.at(-1), 'Rotation row'))[1],
    'keyframe'
  )
  return { ...opened, held: press(keyframe), keyed, key, rotation }
}

test('a keyframe undone while it is pressed stays undone, and can be redone', async () => {
  const { canvas, held, keyed, rotation } = await holdNewKeyframe()

  canvas.pressMod('KeyZ')
  expect(rotation()).toBeUndefined()
  held.moveTo(60, 3)
  held.release()
  expect(rotation()).toBeUndefined()
  canvas.pressMod('KeyZ', { shiftKey: true })
  expect(rotation()).toEqual(keyed)
})

test('a keyframe undone while it is dragged stays undone, and can be redone', async () => {
  const { canvas, held, keyed, rotation } = await holdNewKeyframe()

  held.moveTo(30, 3)
  expect(rotation()).not.toEqual(keyed)
  canvas.pressMod('KeyZ')
  expect(rotation()).toBeUndefined()
  held.moveTo(60, 3)
  held.release()
  expect(rotation()).toBeUndefined()
  canvas.pressMod('KeyZ', { shiftKey: true })
  expect(rotation()).toEqual(keyed)
})

test('a keyframe taken off in the Motion tab while it is pressed stays off', async () => {
  const { canvas, held, keyed, key, rotation } = await holdNewKeyframe()
  expect(document.activeElement).toBe(key)

  key.click()
  await settleFully(canvas)
  expect(rotation()).not.toEqual(keyed)
  const left = rotation()
  held.moveTo(60, 3)
  held.release()
  expect(rotation()).toEqual(left)
})

test('Escape puts back a keyframe being dragged', async () => {
  const { store, canvas, animated } = await openMotion()
  await wait(30)
  const keyframe = expectDefined(keyframesOf(row(POSITION_X))[1], 'keyframe')
  const left = () => Number.parseFloat(keyframe.style.left)
  const before = left()

  const drag = press(keyframe)
  drag.moveTo(60)
  await canvas.settle()
  // The drag is under way: the keyframe has followed the pointer before Escape.
  expect(left() - before).toBeGreaterThan(50)
  pressKey(window.document.body, 'Escape')
  drag.release()

  expect(keyframeTimes(store, animated.card, 'motion/translationX')).toEqual([0, 0.6, 1.4])
})

test('a keyframe follows the pointer while it is dragged, before it is dropped', async () => {
  const { canvas } = await openMotion()
  await wait(30)
  const keyframe = expectDefined(keyframesOf(row(POSITION_X))[1], 'keyframe')
  const before = Number.parseFloat(keyframe.style.left)

  const drag = press(keyframe)
  drag.moveTo(60)
  await canvas.settle()
  const moved = Number.parseFloat(keyframe.style.left)
  drag.release()

  expect(moved - before).toBeGreaterThan(50)
})

test('the Motion tab reads values mid-animation rounded, as the Design panel does', async () => {
  const { store, canvas, animated } = await openMotion()
  await wait(30)
  store.select([animated.card])

  // At 0.1 s the card is an eighth of the way to opaque and a sixth of the way through its move.
  store.setMotionPlayhead(animated.frame, 0.1)
  await settleFully(canvas)

  const panel = byTestId('motion-panel')
  const opacity = within(panel, '[data-property=opacity]').textContent ?? ''
  expect(opacity).toContain('13')
  expect(opacity).not.toContain('12.5')
  expect(within(panel, '[data-property=x]').textContent).toContain('66.67')
  // The card's Opacity row reads the same: rows run dot, its preset, card, Position X, Opacity.
  expect(row(OPACITY).textContent).toContain('13%')
})

test('a row of the timeline selects its layer when clicked', async () => {
  const { store, canvas, animated } = await openMotion()
  await wait(30)
  store.select([])
  await settleFully(canvas)

  // The Dot's own row, the first: its name selects it, as the layers list's would.
  const name = [...row(0).querySelectorAll<HTMLElement>('span')].find(
    (span) => span.textContent?.trim() === 'Dot'
  )
  expectDefined(name, 'Dot name').click()
  await settleFully(canvas)

  expect([...store.state.selectedIds]).toEqual([animated.dot])
})

test("a preset's delay is set from the Motion tab", async () => {
  const { store, canvas, animated } = await openMotion()
  await wait(30)
  press(within(row(1), '[data-slot=preset]')).release()
  await settleFully(canvas)

  await enterNumberField(canvas, byTestId('motion-preset-delay'), '600')

  expect(store.graph.getNode(animated.dot)?.motionPresets[0]?.offset).toBe(0.6)
})

test('the playhead follows the frame the timeline shows', async () => {
  const { store, canvas, animated } = await openMotion()
  await wait(30)
  const second = createSecondFrame(store.graph, store.state.currentPageId)

  store.select([animated.frame])
  await settleFully(canvas)
  expect(store.state.motionPlayhead?.frameId).toBe(animated.frame)
  store.select([second])
  await settleFully(canvas)
  expect(store.state.motionPlayhead?.frameId).toBe(second)
  expect(store.state.motionPlayhead?.time).toBe(0)
})

test('leaving Motion leaves the timeline: layers draw and edit as they rest', async () => {
  const { store, canvas } = await openMotion()
  await wait(30)
  expect(store.state.motionPlayhead).not.toBeNull()

  await leaveMotion(canvas)

  expect(store.state.motionPlayhead).toBeNull()
})

/** The view the canvas tests draw at: the page's origin 100 across and 60 down, at 100%. */
const ORIGIN = { x: 100, y: 60 }
const view = { zoom: 1, panX: ORIGIN.x, panY: ORIGIN.y }
/** The canvas pixel of a point of the scene, at that view. */
const onCanvas = (x: number, y: number) => ({ x: ORIGIN.x + x, y: ORIGIN.y + y })

test('a layer dragged on the canvas keys its move at the playhead', async () => {
  const { store, canvas, animated } = await openMotion()
  store.select([animated.dot])
  store.setMotionPlayhead(animated.frame, 1)
  show(store, view)

  // The dot's centre: it turns there, so it is drawn where it rests.
  canvas.drag(onCanvas(330, 230), onCanvas(330, 270), 8)

  // From the dot's last keyframe before the playhead, its Rotation preset's start, to the playhead.
  expect(keyframeTimes(store, animated.dot, 'motion/translationY')).toEqual([0.4, 1])
  expect(keyframeTimes(store, animated.dot, 'motion/translationX')).toBeUndefined()
  expect(store.graph.getNode(animated.dot)?.y).toBe(200)
})

test('a layer the timeline moved is clicked where it is drawn, not where it rests', async () => {
  const { store, canvas, animated } = await openMotion()
  store.setMotionPlayhead(animated.frame, 1)
  store.select([])
  show(store, view)

  // At 1 s the card, resting at (40, 40) and 120 × 80, is drawn about 190 to the right.
  const drawn = onCanvas(290, 80)
  canvas.click(drawn.x, drawn.y)
  expect([...store.state.selectedIds]).toEqual([animated.card])

  const resting = onCanvas(60, 80)
  canvas.click(resting.x, resting.y)
  expect([...store.state.selectedIds]).not.toContain(animated.card)
})

test('a layer resized from its drawn edge keys its size, and keeps its own', async () => {
  const { store, canvas, animated } = await openMotion()
  store.setMotionPlayhead(animated.frame, 1)
  store.select([animated.card])
  show(store, view)

  // At 1 s the card, 120 × 80 at (40, 40), is drawn 210 to the right: its right edge is at 370.
  canvas.drag(onCanvas(370, 80), onCanvas(410, 80), 8)

  // From its keyframe before the playhead, its opacity at 0.8 s, to the playhead.
  expect(keyframeTimes(store, animated.card, 'width')).toEqual([0.8, 1])
  expect(store.graph.getNode(animated.card)?.width).toBe(120)
  store.undo.undo()
  expect(keyframeTimes(store, animated.card, 'width')).toBeUndefined()
  expect(store.graph.getNode(animated.card)?.width).toBe(120)
})

test('a layer turned from its drawn corner keys its rotation, and keeps its own', async () => {
  const { store, canvas, animated } = await openMotion()
  store.setMotionPlayhead(animated.frame, 1)
  store.select([animated.card])
  show(store, view)

  // Just outside the drawn top-right corner, (370, 40), and round to below it.
  canvas.drag(onCanvas(378, 32), onCanvas(390, 110), 8)

  expect(keyframeTimes(store, animated.card, 'motion/rotation')?.at(-1)).toBe(1)
  expect(store.graph.getNode(animated.card)?.rotation).toBe(0)
})

test('a layer keyed wider resizes again from its drawn edge', async () => {
  const { store, canvas, animated } = await openMotion()
  store.setMotionPlayhead(animated.frame, 1)
  store.select([animated.card])
  show(store, view)
  canvas.drag(onCanvas(370, 80), onCanvas(410, 80), 8)

  // Drawn 160 wide now: its right edge is at 410.
  canvas.drag(onCanvas(410, 80), onCanvas(430, 80), 8)

  expect(keyframeTimes(store, animated.card, 'width')).toEqual([0.8, 1])
  const widths = store.graph
    .getNode(animated.card)
    ?.keyframeTracks.width?.keyframes.map((keyframe) =>
      keyframe.value.type === 'FLOAT' ? Math.round(keyframe.value.value * 100) / 100 : null
    )
  expect(widths).toEqual([120, 180])
  expect(store.graph.getNode(animated.card)?.width).toBe(120)
})
