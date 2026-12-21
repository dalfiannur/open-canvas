import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import DesignPanel from '@/components/DesignPanel.vue'

import { wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { propertyField } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const tick = () => wait(0)

/** A frame 160 wide in one 300 wide, inside a top-level frame 360 wide; the inner one is selected. */
async function nestedFrame() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const page = store.state.currentPageId
  const top = store.graph.createNode('FRAME', page, { x: 0, y: 0, width: 360, height: 240 })
  const middle = store.graph.createNode('FRAME', top.id, { x: 20, y: 20, width: 300, height: 200 })
  const inner = store.graph.createNode('FRAME', middle.id, {
    x: 10,
    y: 10,
    width: 160,
    height: 100
  })
  store.select([inner.id])
  await panel.settle()
  return { panel, store, id: inner.id }
}

/** Opens the Width field's sizing menu and chooses `option`, as a pointer does in Reka's menu. */
async function choose(panel: MountedComponent, option: string) {
  const trigger = [
    ...propertyField(panel.root, 'width').querySelectorAll<HTMLElement>('[role=combobox]')
  ].find((element) => element.getAttribute('aria-label') === 'Width')
  if (!trigger) throw new Error('No Width sizing menu')
  trigger.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerType: 'mouse'
    })
  )
  await panel.settle()
  await tick()
  const item = [...document.querySelectorAll<HTMLElement>('[role=option]')].find(
    (element) => element.textContent?.trim() === option
  )
  if (!item) throw new Error(`No option "${option}"`)
  item.click()
  await panel.settle()
  await tick()
}

test('a relative share reads to two decimals while the layer keeps it exact', async () => {
  const { panel, store, id } = await nestedFrame()
  const width = () => propertyField(panel.root, 'width')
  const relativeWidth = () => store.graph.getNode(id)?.relativeWidth

  await choose(panel, 'Relative')
  expect(width().getAttribute('aria-valuenow')).toBe('53.33')
  expect(width().textContent).toContain('%')
  const parentShare = relativeWidth()
  expect(parentShare?.basis).toBe('PARENT')
  expect(parentShare?.percent).toBeCloseTo(160 / 3, 10)

  await choose(panel, 'Top-level frame')
  expect(width().getAttribute('aria-valuenow')).toBe('44.44')
  expect(width().textContent).toContain('vw')
  const share = relativeWidth()
  expect(share?.basis).toBe('VIEWPORT')
  expect(share?.percent).toBeCloseTo(400 / 9, 10)

  // Opening the field and leaving it unedited writes nothing back, not the rounded share.
  width().focus()
  await tick()
  const input = width().querySelector('input')
  if (!input) throw new Error('The width field did not open an input')
  input.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true })
  )
  await tick()
  expect(relativeWidth()).toEqual(share)
})
