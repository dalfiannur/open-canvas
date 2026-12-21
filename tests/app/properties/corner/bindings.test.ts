import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import DesignPanel from '@/components/DesignPanel.vue'

import { enterNumberField, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, propertyField, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const paths = ['topLeftRadius', 'topRightRadius', 'bottomRightRadius', 'bottomLeftRadius'] as const

test('collapsed equivalent corners preserve their shared token through expansion and edits', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const collection = store.graph.createCollection('Corners')
  const variable = store.graph.createVariable('Radius/shared', 'FLOAT', collection.id, 12)
  const node = store.graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Shared corner bindings',
    x: 100,
    y: 100,
    width: 160,
    height: 120,
    cornerRadius: 0,
    independentCorners: true,
    topLeftRadius: 12,
    topRightRadius: 12,
    bottomRightRadius: 12,
    bottomLeftRadius: 12,
    boundVariables: {
      topLeftRadius: variable.id,
      topRightRadius: variable.id,
      bottomRightRadius: variable.id,
      bottomLeftRadius: variable.id
    }
  })
  store.select([node.id])
  await panel.settle()

  const field = () => propertyField(panel.root, 'cornerRadius')
  expect(field().hasAttribute('data-bound')).toBe(true)
  // A bound number shows its value; the variable button names the variable.
  expect(field().textContent).toContain('12')
  // Hovering the variable button names the variable once the tooltip delay has passed.
  button(field(), 'Apply variable').dispatchEvent(
    new PointerEvent('pointerover', { bubbles: true })
  )
  await wait(500)
  expect(document.querySelector('[role=tooltip]')?.textContent?.trim()).toBe('Radius/shared')
  button(field(), 'Apply variable').dispatchEvent(new PointerEvent('pointerout', { bubbles: true }))

  const readCorners = () => {
    const current = store.graph.getNode(node.id)
    if (!current) throw new Error('Missing fixture')
    return {
      values: paths.map((path) => current[path]),
      bindings: paths.map((path): string | null => current.boundVariables[path] ?? null),
      independent: current.independentCorners
    }
  }
  const original = readCorners()
  const toggle = () => button(section(panel.root, 'Appearance'), 'Independent corner radii')
  const inputValue = () => field().querySelector('input')?.value

  toggle().click()
  await panel.settle()
  for (const path of paths) {
    expect(propertyField(panel.root, path).hasAttribute('data-bound')).toBe(true)
    expect(propertyField(panel.root, path).textContent).toContain('12')
  }
  expect(readCorners()).toEqual(original)

  toggle().click()
  await panel.settle()
  expect(field().hasAttribute('data-bound')).toBe(true)

  // Leaving the field unedited writes nothing back.
  field().focus()
  await wait(0)
  expect(inputValue()).toBe('12')
  field().querySelector('input')?.blur()
  await panel.settle()
  expect(readCorners()).toEqual(original)

  // Escape drops a typed value.
  await enterNumberField(panel, field(), '18', 'Escape')
  await panel.settle()
  expect(field().hasAttribute('data-bound')).toBe(true)
  expect(readCorners()).toEqual(original)

  await enterNumberField(panel, field(), '24')
  expect(readCorners()).toEqual({
    values: [24, 24, 24, 24],
    bindings: [null, null, null, null],
    independent: false
  })

  store.undo.undo()
  await panel.settle()
  expect(field().hasAttribute('data-bound')).toBe(true)
  expect(readCorners()).toEqual(original)

  store.undo.redo()
  expect(readCorners()).toEqual({
    values: [24, 24, 24, 24],
    bindings: [null, null, null, null],
    independent: false
  })
})
