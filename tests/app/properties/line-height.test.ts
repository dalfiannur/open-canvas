import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import {
  chooseOption,
  enterNumberField,
  openNumberField,
  pressKey,
  settleFully,
  typeNumberField
} from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** Mounts the Design panel over one selected text layer built from `props`. */
async function panelWithText(props: Record<string, unknown>) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const text = store.graph.createNode('TEXT', store.state.currentPageId, {
    x: 100,
    y: 100,
    width: 240,
    height: 80,
    ...props
  })
  store.select([text.id])
  await panel.settle()
  const node = () => expectDefined(store.graph.getNode(text.id), 'text layer')
  const field = (property: string) =>
    expectDefined(
      panel.root.querySelector<HTMLElement>(`[data-property=${JSON.stringify(property)}]`),
      property
    )
  const spinbutton = (name: string) =>
    expectDefined(
      panel.root.querySelector<HTMLElement>(
        `[role=spinbutton][aria-label=${JSON.stringify(name)}]`
      ),
      name
    )
  return { panel, store, id: text.id, node, field, spinbutton }
}

test('automatic line height survives focus and can be restored with undo', async () => {
  const { panel, store, id, node, field, spinbutton } = await panelWithText({
    text: 'Line height',
    fontSize: 24,
    lineHeight: null
  })
  const mode = () => button(panel.root, 'Line height mode')
  expect(field('lineHeight').textContent).toContain('Auto')

  store.updateNode(id, { fontSize: 30 })
  await panel.settle()
  const input = await openNumberField(panel, spinbutton('Line height'))
  expect(input.value).toBe('36')
  pressKey(input, 'Escape')
  await panel.settle()
  expect(node().lineHeight).toBeNull()

  await enterNumberField(panel, spinbutton('Line height'), '32')
  expect(node().lineHeight).toEqual({ value: 32, unit: 'PIXELS' })
  await chooseOption(panel, mode(), 'Auto')
  expect(field('lineHeight').textContent).toContain('Auto')
  store.undo.undo()
  await settleFully(panel)
  expect(node().lineHeight).toEqual({ value: 32, unit: 'PIXELS' })

  button(field('lineHeight'), 'Apply variable').click()
  await settleFully(panel)
  const inPopup = (name: string) =>
    expectDefined(
      [...document.querySelectorAll('button')].find(
        (element) => element.textContent?.trim() === name
      ),
      name
    )
  inPopup('Create number variable from 32').click()
  await settleFully(panel)
  const name = expectDefined(
    document.querySelector<HTMLInputElement>('input[placeholder="Variable name"]'),
    'variable name'
  )
  name.value = 'Typography/Line height/Body'
  name.dispatchEvent(new Event('input', { bubbles: true }))
  await settleFully(panel)
  inPopup('Create').click()
  await settleFully(panel)
  expect(field('lineHeight').hasAttribute('data-bound')).toBe(true)
  expect(node().boundVariables.lineHeight).toBeDefined()

  await chooseOption(panel, mode(), 'Auto')
  expect(field('lineHeight').hasAttribute('data-bound')).toBe(false)
  expect(field('lineHeight').textContent).toContain('Auto')
  store.undo.undo()
  await settleFully(panel)
  expect(field('lineHeight').hasAttribute('data-bound')).toBe(true)
})

test('a typed % or px switches the unit of line height and letter spacing', async () => {
  const { panel, store, node, field, spinbutton } = await panelWithText({
    text: 'Units',
    fontSize: 20,
    lineHeight: { value: 24, unit: 'PIXELS' },
    letterSpacing: { value: 0, unit: 'PIXELS' }
  })
  const read = (key: 'lineHeight' | 'letterSpacing') => node()[key]
  const type = (name: string, text: string) => enterNumberField(panel, spinbutton(name), text)
  const undo = async () => {
    store.undo.undo()
    await settleFully(panel)
  }

  await type('Line height', '150%')
  expect(read('lineHeight')).toEqual({ value: 150, unit: 'PERCENT' })
  expect(field('lineHeight').textContent).toContain('%')
  await type('Line height', '30px')
  expect(read('lineHeight')).toEqual({ value: 30, unit: 'PIXELS' })
  // Stepping a typed value keeps the unit typed after it.
  let input = await typeNumberField(panel, spinbutton('Line height'), '150%')
  pressKey(input, 'ArrowUp')
  await panel.settle()
  // The canvas previews the stepped value in the unit typed, before Enter commits it.
  expect(read('lineHeight')).toEqual({ value: 151, unit: 'PERCENT' })
  pressKey(input, 'Enter')
  await panel.settle()
  expect(read('lineHeight')).toEqual({ value: 151, unit: 'PERCENT' })
  await type('Line height', '30px')
  expect(read('lineHeight')).toEqual({ value: 30, unit: 'PIXELS' })
  await type('Letter spacing', '2%')
  expect(read('letterSpacing')).toEqual({ value: 2, unit: 'PERCENT' })

  await undo()
  expect(read('letterSpacing')).toEqual({ value: 0, unit: 'PIXELS' })
  await undo()
  expect(read('lineHeight')).toEqual({ value: 151, unit: 'PERCENT' })

  // A value stepped below zero stays that value, not an expression subtracting from the start.
  await type('Letter spacing', '2px')
  expect(read('letterSpacing')).toEqual({ value: 2, unit: 'PIXELS' })
  input = await typeNumberField(panel, spinbutton('Letter spacing'), '0px')
  pressKey(input, 'ArrowDown')
  pressKey(input, 'ArrowDown')
  await panel.settle()
  pressKey(input, 'Enter')
  await panel.settle()
  expect(read('letterSpacing')).toEqual({ value: -2, unit: 'PIXELS' })

  // The value a field opens with is that value, not an expression: Enter keeps it, ArrowUp steps up.
  input = await openNumberField(panel, spinbutton('Letter spacing'))
  pressKey(input, 'Enter')
  await panel.settle()
  expect(read('letterSpacing')).toEqual({ value: -2, unit: 'PIXELS' })
  input = await openNumberField(panel, spinbutton('Letter spacing'))
  pressKey(input, 'ArrowUp')
  pressKey(input, 'Enter')
  await panel.settle()
  expect(read('letterSpacing')).toEqual({ value: -1, unit: 'PIXELS' })

  // Escape puts back the value and unit the layer had, whatever unit the preview showed.
  input = await typeNumberField(panel, spinbutton('Letter spacing'), '3%')
  pressKey(input, 'ArrowUp')
  await panel.settle()
  expect(read('letterSpacing')).toEqual({ value: 4, unit: 'PERCENT' })
  pressKey(input, 'Escape')
  await panel.settle()
  expect(read('letterSpacing')).toEqual({ value: -1, unit: 'PIXELS' })

  // A change of unit alone, with the number kept, is a commit and an undo step of its own.
  expect(read('lineHeight')).toEqual({ value: 151, unit: 'PERCENT' })
  await type('Line height', '151px')
  expect(read('lineHeight')).toEqual({ value: 151, unit: 'PIXELS' })
  await undo()
  expect(read('lineHeight')).toEqual({ value: 151, unit: 'PERCENT' })
})
