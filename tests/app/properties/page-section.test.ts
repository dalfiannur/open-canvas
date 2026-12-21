import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import PageSection from '@/components/properties/PageSection.vue'

import { enterNumberField } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

test('page background uses the shared paint field for hex and alpha', async () => {
  const panel = await mountInStore(PageSection)
  mounted = panel
  const { store, root } = panel

  const hex = expectDefined(
    root.querySelector<HTMLInputElement>('input[aria-label="Page background"]'),
    'page background input'
  )
  hex.value = '336699'
  hex.dispatchEvent(new Event('change', { bubbles: true }))
  await panel.settle()

  let color = store.state.pageColor
  expect(color.r).toBeCloseTo(0.2, 2)
  expect(color.g).toBeCloseTo(0.4, 2)
  expect(color.b).toBeCloseTo(0.6, 2)

  const opacity = expectDefined(
    root.querySelector<HTMLElement>('[role=spinbutton][aria-label="Opacity"]'),
    'opacity field'
  )
  await enterNumberField(panel, opacity, '50')

  color = store.state.pageColor
  expect(color.a).toBeCloseTo(0.5, 2)
  expect(color.b).toBeCloseTo(0.6, 2)
})
