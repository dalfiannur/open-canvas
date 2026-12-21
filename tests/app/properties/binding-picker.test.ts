import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import BindingFieldStates from '@/components/properties/binding/examples/States.vue'

import { settleFully, typeIntoInput, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, dialogNamed } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

function fieldLabelled(root: ParentNode, label: string): HTMLElement {
  return expectDefined(root.querySelector<HTMLElement>(`[aria-label="${label}"]`), label)
}

async function click(panel: MountedComponent, target: HTMLElement) {
  target.click()
  await wait(20)
  await panel.settle()
}

test('the create form needs a name, creates and binds on submit, and the picker detaches it', async () => {
  const panel = await mountInStore(BindingFieldStates)
  mounted = panel
  const field = fieldLabelled(panel.root, 'Unbound field')
  expect(field.hasAttribute('data-unbound')).toBe(true)

  await click(panel, button(field, 'Apply variable'))
  const picker = () => expectDefined(dialogNamed('Apply variable'), 'picker')
  button(picker(), 'Create number variable').click()
  await panel.settle()
  await panel.settle()

  const input = expectDefined(
    picker().querySelector<HTMLInputElement>('input[placeholder="Variable name"]'),
    'name input'
  )
  // The form takes the keyboard at once, and offers no empty name.
  expect(document.activeElement).toBe(input)
  const create = button(picker(), 'Create')
  expect(create.disabled).toBe(true)

  typeIntoInput(input, 'New spacing')
  await panel.settle()
  expect(create.disabled).toBe(false)
  create.form?.requestSubmit()
  await settleFully(panel)
  expect(field.hasAttribute('data-bound')).toBe(true)
  expect(field.hasAttribute('data-unbound')).toBe(false)
  expect(field.textContent).toContain('New spacing')

  await click(panel, button(field, 'Apply variable'))
  await click(panel, button(picker(), 'Detach variable'))
  await settleFully(panel)
  expect(field.hasAttribute('data-unbound')).toBe(true)
  expect(field.hasAttribute('data-bound')).toBe(false)
})
