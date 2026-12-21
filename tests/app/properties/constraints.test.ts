import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { ConstraintType } from '@open-pencil/scene-graph'

import DesignPanel from '@/components/DesignPanel.vue'

import { wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const tick = () => wait(0)

/** A frame with two children, the second pinned to the right, and the first child selected. */
async function constrainedChildren() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Constraint frame',
    x: 100,
    y: 100,
    width: 100,
    height: 100
  })
  const first = store.graph.createNode('RECTANGLE', frame.id, {
    name: 'First child',
    x: 10,
    y: 10,
    width: 20,
    height: 20
  })
  const second = store.graph.createNode('RECTANGLE', frame.id, {
    name: 'Second child',
    x: 70,
    y: 70,
    width: 20,
    height: 20,
    horizontalConstraint: 'MAX'
  })
  store.select([first.id])
  await panel.settle()
  const horizontal = (id: string): ConstraintType | undefined =>
    store.graph.getNode(id)?.horizontalConstraint
  return { panel, store, frameId: frame.id, firstId: first.id, secondId: second.id, horizontal }
}

/** Opens the select named `label` and chooses `option`, as a pointer does in Reka's menu. */
async function choose(panel: MountedComponent, label: string, option: string) {
  const trigger = [
    ...section(panel.root, 'Constraints').querySelectorAll<HTMLElement>('[role=combobox]')
  ].find((element) => element.getAttribute('aria-label') === label)
  if (!trigger) throw new Error(`No select named "${label}"`)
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

test('shows constraints only for eligible frame children', async () => {
  const { panel, store, frameId } = await constrainedChildren()
  expect(section(panel.root, 'Constraints')).toBeDefined()

  store.select([frameId])
  await panel.settle()
  expect(() => section(panel.root, 'Constraints')).toThrow()
})

test('pin diagram and selects update constraint state', async () => {
  const { panel, firstId, horizontal } = await constrainedChildren()
  const pin = (name: string) => button(section(panel.root, 'Constraints'), name)
  expect(pin('Left').getAttribute('aria-pressed')).toBe('true')

  pin('Right').click()
  await panel.settle()
  expect(horizontal(firstId)).toBe('MAX')

  pin('Left').dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true })
  )
  await panel.settle()
  expect(horizontal(firstId)).toBe('STRETCH')

  await choose(panel, 'Horizontal constraint', 'Scale')
  expect(horizontal(firstId)).toBe('SCALE')
})

test('multi-selection constraint changes undo in one step', async () => {
  const { panel, store, firstId, secondId, horizontal } = await constrainedChildren()
  store.select([firstId, secondId])
  await panel.settle()
  const both = () => [horizontal(firstId), horizontal(secondId)]
  const select = section(panel.root, 'Constraints').querySelector(
    '[role=combobox][aria-label="Horizontal constraint"]'
  )
  expect(select?.textContent).toContain('Mixed')

  await choose(panel, 'Horizontal constraint', 'Center')
  expect(both()).toEqual(['CENTER', 'CENTER'])

  store.undo.undo()
  expect(both()).toEqual(['MIN', 'MAX'])
})
