import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { openPopup, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, popupEntry, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const IPHONE = 'iPhone Air 420 × 912'
const IPAD = 'iPad mini 8.3 744 × 1133'

/** A preset's button by its name and size, as the row reads: they are two spans. */
const presetButton = (root: ParentNode, name: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('button[data-frame-preset]')].find(
    (element) =>
      [...element.querySelectorAll('span')].map((span) => span.textContent?.trim()).join(' ') ===
      name
  )
const hasButton = (root: ParentNode, name: string) => presetButton(root, name) !== undefined

test('creates and resizes a frame with presets', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store, root } = panel
  const rect = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 80,
    height: 80
  })
  store.select([rect.id])
  store.setTool('FRAME')
  await panel.settle()

  const selected = () => store.getSelectedNodes()[0]
  const sizeOf = () => {
    const node = selected()
    return { type: node?.type, name: node?.name, width: node?.width, height: node?.height }
  }
  const resized = (width: number, height: number) => ({
    type: 'FRAME' as const,
    name: 'iPhone Air',
    width,
    height
  })

  expect(section(root, 'Frame')).toBeDefined()
  expect(hasButton(root, IPHONE)).toBe(true)
  expect(hasButton(root, IPAD)).toBe(false)

  button(root, 'Tablet').click()
  await settleFully(panel)
  expect(hasButton(root, IPAD)).toBe(true)

  expectDefined(presetButton(root, IPHONE)).click()
  await settleFully(panel)

  expect(sizeOf()).toEqual(resized(420, 912))
  expect(store.state.activeTool).toBe('SELECT')

  store.undo.undo()
  await settleFully(panel)
  expect(selected()?.type).toBe('RECTANGLE')

  store.undo.redo()
  await settleFully(panel)
  expect(sizeOf()).toEqual(resized(420, 912))

  const framePreset = () => button(root, 'Frame preset')
  await openPopup(panel, framePreset())
  const optionNames = [...document.querySelectorAll('[role=option]')].map((option) =>
    option.textContent?.trim()
  )
  expect(optionNames).not.toContain('Wireframe')
  expect(optionNames).toContain('Desktop')
  const desktop = popupEntry('option', 'Desktop')
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    desktop.dispatchEvent(
      new PointerEvent(type, { button: 0, pointerType: 'mouse', bubbles: true, cancelable: true })
    )
  }
  await settleFully(panel)

  expect(sizeOf()).toEqual(resized(1440, 1024))
  expect(expectDefined(framePreset()).textContent).toContain('Desktop')

  store.undo.undo()
  await settleFully(panel)
  expect(sizeOf()).toEqual(resized(420, 912))

  store.undo.redo()
  await settleFully(panel)
  expect(sizeOf()).toEqual(resized(1440, 1024))
})
