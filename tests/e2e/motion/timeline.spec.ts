import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { motionDriver, type AnimatedFrame } from '#tests/helpers/canvas/motion/driver'

const editor = useEditorSetup()
const motion = motionDriver(() => editor.page)
let animated: AnimatedFrame | undefined

const timeline = () => editor.page.getByTestId('motion-timeline')
const rows = () => timeline().getByRole('tree').getByRole('treeitem')

test.beforeEach(async () => {
  animated = await motion.addAnimatedFrame()
  await editor.page.getByTestId('properties-tab-motion').click()
  await expect(timeline()).toBeVisible()
  // Until the lanes are measured the whole timeline is a pixel wide, its keyframes on one another.
  const keyframes = rows().nth(3).locator('[data-slot=keyframe]')
  await expect
    .poll(async () => {
      const first = await keyframes.nth(0).boundingBox()
      const second = await keyframes.nth(1).boundingBox()
      return first !== null && second !== null && second.x >= first.x + first.width
    })
    .toBe(true)
})

test.afterEach(async () => {
  await editor.page.getByTestId('properties-tab-design').click()
  await motion.close(animated)
})

test('a pinch zooms the lanes about the pointer, and a sideways swipe scrolls through time', async () => {
  const keyframes = rows().nth(3).locator('[data-slot=keyframe]')
  const at = async (index: number) => (await keyframes.nth(index).boundingBox())?.x ?? 0
  const before = { first: await at(0), second: await at(1) }
  const box = await keyframes.nth(1).boundingBox()
  if (!box) throw new Error('no keyframe')
  // A trackpad pinch reaches the page as Ctrl with the wheel; the keyframe under the pointer stays.
  await editor.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await editor.page.keyboard.down('Control')
  await editor.page.mouse.wheel(0, -50)
  await editor.page.keyboard.up('Control')
  const zoomed = { first: await at(0), second: await at(1) }
  expect(zoomed.second - zoomed.first).toBeGreaterThan((before.second - before.first) * 1.2)
  expect(Math.abs(zoomed.second - before.second)).toBeLessThan(2)
  await editor.page.mouse.wheel(60, 0)
  expect(await at(1)).toBeLessThan(zoomed.second - 50)
})

test('a timeline of many layers mounts the rows in view, reached by scrolling and keys', async () => {
  await editor.page.getByTestId('properties-tab-design').click()
  const crowd = await motion.addCrowdedFrame(100)
  await motion.select([crowd])
  await editor.page.getByTestId('properties-tab-motion').click()
  // Topmost first, so the last dot drawn is the first row.
  const first = rows().filter({ hasText: 'Dot 99' })
  const last = rows().filter({ hasText: /^Dot 0$/ })
  await expect(first).toBeVisible()
  await expect(last).toHaveCount(0)

  // A keyframe's drag goes on once its row is scrolled out of view.
  const keyframe = await rows().nth(1).locator('[data-slot=keyframe]').nth(1).boundingBox()
  if (!keyframe) throw new Error('no keyframe')
  const from = { x: keyframe.x + keyframe.width / 2, y: keyframe.y + keyframe.height / 2 }
  await editor.page.mouse.move(from.x, from.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(from.x - 40, from.y, { steps: 4 })
  await editor.page.mouse.wheel(0, 100_000)
  await expect(last).toBeVisible()
  await expect(first).toHaveCount(0)
  const dot = await motion.childNamed(crowd, 'Dot 99')
  const unmounted = (await motion.keyframeTimes(dot, 'opacity'))?.[1] ?? 0
  expect(unmounted).toBeLessThan(1)
  await editor.page.mouse.move(from.x - 80, from.y, { steps: 4 })
  await editor.page.mouse.up()
  const released = (await motion.keyframeTimes(dot, 'opacity'))?.[1] ?? 0
  expect(released).toBeGreaterThan(0)
  expect(released).toBeLessThan(unmounted)

  await last.focus()
  await editor.page.keyboard.press('Home')
  await expect(first).toBeFocused()
})
