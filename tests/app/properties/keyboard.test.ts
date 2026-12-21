import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { pressKey, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { comboboxNamed, section, spinbutton } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** The Design panel over a selected layer of `type`. */
async function panelOver(type: 'RECTANGLE' | 'TEXT', props: Record<string, unknown> = {}) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const node = panel.store.graph.createNode(type, panel.store.state.currentPageId, {
    x: 120,
    y: 140,
    width: 180,
    height: 100,
    ...props
  })
  panel.store.select([node.id])
  await panel.settle()
  return { panel, node }
}

/** The controls the Tab key stops at, in the order it visits them. */
function tabStops(root: ParentNode): Element[] {
  return [
    ...root.querySelectorAll(
      'input:not([disabled]), button:not([disabled]), [role=combobox], [role=spinbutton], [tabindex]'
    )
  ].filter((element) => element.getAttribute('tabindex') !== '-1')
}

test('property fields follow keyboard tab order', async () => {
  const { panel } = await panelOver('RECTANGLE')
  const position = section(panel.root, 'Position')
  const x = spinbutton(position, 'X Axis')
  const y = spinbutton(position, 'Y Axis')

  const stops = tabStops(panel.root)

  expect(stops.indexOf(y)).toBe(stops.indexOf(x) + 1)
  expect(stops.indexOf(x)).toBeGreaterThanOrEqual(0)
})

test('select and switch controls work from the keyboard', async () => {
  const { panel, node } = await panelOver('TEXT', { text: 'Keyboard typography' })
  const typography = section(panel.root, 'Typography')
  const textCase = comboboxNamed(typography, 'Text case')

  textCase.focus()
  pressKey(textCase, 'Enter')
  await settleFully(panel)
  const uppercase = expectDefined(
    [...document.querySelectorAll<HTMLElement>('[role=option]')].find(
      (option) => option.textContent.trim() === 'Uppercase'
    ),
    'Uppercase option'
  )
  uppercase.focus()
  pressKey(uppercase, 'Enter')
  await settleFully(panel)
  expect(document.querySelector('[role=option]')).toBeNull()

  const ligatures = expectDefined(
    typography.querySelector<HTMLElement>('[role=switch][aria-label="Standard ligatures"]'),
    'Standard ligatures switch'
  )
  ligatures.focus()
  // A browser turns Space on a button into a click, which happy-dom does not; Reka's switch
  // answers Enter itself.
  pressKey(ligatures, 'Enter')
  await settleFully(panel)

  const state = panel.store.graph.getNode(node.id)
  expect(state?.textCase).toBe('UPPER')
  expect(state?.fontFeatures).toContainEqual({ tag: 'LIGA', enabled: false })
})
