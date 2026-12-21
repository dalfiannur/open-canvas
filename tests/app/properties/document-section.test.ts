import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DocumentSection from '@/components/properties/DocumentSection.vue'

import { chooseOption, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let panel: MountedComponent
beforeEach(async () => {
  panel = await mountInStore(DocumentSection)
  panel.store.setPageColor({ r: 0.2, g: 0.4, b: 0.6, a: 1 })
  await panel.settle()
})
afterEach(() => {
  panel.unmount()
})

const profileSelect = () =>
  expectDefined(
    section(panel.root, 'Document').querySelector<HTMLElement>('[data-property=color-profile]'),
    'color profile select'
  )
const dialog = () => document.querySelector<HTMLElement>('[role=alertdialog]')
const profile = () => ({
  space: panel.store.state.documentColorSpace,
  pageColor: panel.store.state.pageColor
})

async function chooseProfile(name: string): Promise<HTMLElement> {
  await chooseOption(panel, profileSelect(), name)
  return expectDefined(dialog(), 'color profile dialog')
}

/** Waits for what the dialog's choice loads before it changes the profile. */
async function until(done: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200 && !done(); attempt++) await settleFully(panel)
  expect(done()).toBe(true)
}

test('choosing a color profile asks how, and Cancel keeps the profile', async () => {
  const asking = await chooseProfile('Display P3')
  button(asking, 'Cancel').click()
  await settleFully(panel)
  expect(dialog()).toBeNull()
  expect(profile().space).toBe('srgb')
  expect(profileSelect().textContent?.trim()).toBe('sRGB')
})

test('Assign keeps the values, and one undo puts the profile back', async () => {
  const asking = await chooseProfile('Display P3')
  button(asking, 'Assign').click()
  await settleFully(panel)
  expect(dialog()).toBeNull()
  const assigned = profile()
  expect(assigned.space).toBe('display-p3')
  expect(assigned.pageColor.b).toBeCloseTo(0.6, 5)

  panel.store.undo.undo()
  await until(() => profile().space === 'srgb')
})

test('Convert rewrites the values to keep the colors, and one undo puts them back', async () => {
  const asking = await chooseProfile('Display P3')
  button(asking, 'Convert').click()
  await settleFully(panel)
  expect(dialog()).toBeNull()
  // Converting loads every page and the converter first, so the profile changes once they arrive.
  await until(() => profile().space === 'display-p3')
  // The same blue takes less of P3's wider blue primary.
  expect(profile().pageColor.b).toBeLessThan(0.6)

  panel.store.undo.undo()
  await until(() => profile().space === 'srgb')
  expect(profile().pageColor.b).toBeCloseTo(0.6, 5)
})
