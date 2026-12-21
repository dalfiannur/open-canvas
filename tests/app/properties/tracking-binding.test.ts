import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { enterNumberField, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, dialogNamed, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

async function click(panel: MountedComponent, target: HTMLElement) {
  target.click()
  await wait(20)
  await panel.settle()
}

test('letter spacing variable lifecycle', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const id = store.createShape('TEXT', 100, 100, 240, 80)
  store.updateNode(id, {
    text: 'Tracking review',
    fontSize: 24,
    letterSpacing: { value: 2, unit: 'PIXELS' }
  })
  store.select([id])
  await panel.settle()

  const typography = section(panel.root, 'Typography')
  const field = () =>
    expectDefined(
      typography.querySelector<HTMLElement>('[data-property="letterSpacing"]'),
      'letter spacing'
    )
  const picker = () => expectDefined(dialogNamed('Apply variable'), 'variable picker')
  expect(field().textContent).toContain('px')
  await click(panel, button(field(), 'Apply variable'))
  await click(panel, button(picker(), 'Create number variable from 2'))
  const name = expectDefined(
    picker().querySelector<HTMLInputElement>('input[placeholder="Variable name"]'),
    'variable name'
  )
  name.value = 'Typography/Tracking/Comfortable'
  name.dispatchEvent(new Event('input', { bubbles: true }))
  await panel.settle()
  await click(panel, button(picker(), 'Create'))
  expect(field().hasAttribute('data-bound')).toBe(true)

  // Focusing the bound field to edit it keeps it bound until a different number is committed.
  field().focus()
  await panel.settle()
  expect(field().hasAttribute('data-bound')).toBe(true)

  await enterNumberField(panel, field(), '3')
  expect(store.graph.getNode(id)?.letterSpacing).toEqual({ value: 3, unit: 'PIXELS' })
  expect(field().hasAttribute('data-bound')).toBe(false)
  store.undo.undo()
  await panel.settle()
  expect(field().hasAttribute('data-bound')).toBe(true)
  await click(panel, button(field(), 'Apply variable'))
  await click(panel, button(picker(), 'Detach variable'))
  expect(field().hasAttribute('data-bound')).toBe(false)
})
