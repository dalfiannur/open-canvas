import type { Page } from '@playwright/test'

import type { BehaviourTransition } from '@open-pencil/scene-graph/behaviours'

import { expect } from '#tests/e2e/fixtures'
import type * as IslandScenes from '#tests/helpers/components/island/scenes'
import { propertySection } from '#tests/helpers/properties'
import { pageModule } from '#tests/helpers/runner/browser/handle'

/** The scenes the node-side island tests build, which the page builds on its own store. */
function scenes(page: Page) {
  return pageModule<typeof IslandScenes>(page, '/tests/helpers/components/island-scenes.ts')
}

/** The live island a previewing canvas runs for a top-level layer. */
export function island(page: Page, layerId: string) {
  return page.locator(`[data-island="${layerId}"]`)
}

export async function startPreview(page: Page) {
  await page.keyboard.press('ControlOrMeta+Alt+Enter')
  await expect(page.getByRole('button', { name: /Leave preview/ })).toBeVisible()
}

/** Adds the Switch behaviour to the selected set, binding its value to State. */
export async function addSwitchBehaviour(page: Page) {
  const section = propertySection(page, 'Behaviour')
  await section.getByRole('button', { name: 'Add behaviour' }).click()
  await page.getByRole('option', { name: /Switch/ }).click()
  await section.getByRole('combobox', { name: 'Checked' }).click()
  await page.getByRole('option', { name: 'State' }).click()
  await expect(section.getByText('Ready', { exact: true })).toBeVisible()
}

/**
 * A Switch set whose State=On and State=Off variants differ, and an Off instance below it,
 * either on the page or inside a frame, as a settings row holds one.
 */
export async function createSwitch(page: Page, { nested = false } = {}) {
  const module = await scenes(page)
  return module.evaluate((scenes, nested) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    return scenes.createSwitch(store, { nested })
  }, nested)
}

/** Makes a Switch set a switch through the store, its value bound to State, without the panel. */
export async function setSwitchBehaviour(
  page: Page,
  setId: string,
  options: { transition?: BehaviourTransition } = {}
) {
  const module = await scenes(page)
  await module.evaluate(
    (scenes, { setId, options }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      scenes.setSwitchBehaviour(store, setId, options)
    },
    { setId, options }
  )
}

/** A popover in a frame: its content below its trigger, drawn only in the Open variant's frame. */
export async function createPopover(page: Page) {
  const module = await scenes(page)
  return module.evaluate((scenes) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    return scenes.createOverlay(store, 'popover')
  })
}
