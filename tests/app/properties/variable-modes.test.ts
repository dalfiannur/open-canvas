import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { getNodeExplicitVariableModeId } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { chooseOption, openPopup, pressKey, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, comboboxNamed, popupEntry, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

test('Apply variable mode sets a frame’s theme for what is in it, shows it as a row, and Auto clears it', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const { graph } = store
  const theme = graph.createCollection('Theme')
  graph.renameMode(theme.id, theme.defaultModeId, 'Light')
  graph.createMode(theme.id, 'Dark')
  // Nothing binds a Theme variable yet: the menu is there to pick the theme first.
  const frame = store.createShape('FRAME', 100, 100, 200, 160)
  const card = store.createShape('RECTANGLE', 20, 20, 80, 80, frame)
  store.select([frame])
  await panel.settle()

  const modeOf = (id: string) => {
    const modeId = graph.getNodeVariableModeId(id, theme.id)
    return graph.variableCollections.get(theme.id)?.modes.find((mode) => mode.modeId === modeId)
      ?.name
  }
  const appearance = () => section(panel.root, 'Appearance')
  const rows = () => appearance().querySelectorAll<HTMLElement>('[data-variable-mode-row]')
  expect(rows()).toHaveLength(0)

  await openPopup(panel, button(appearance(), 'Apply variable mode'))
  pressKey(popupEntry('menuitem', 'Theme'), 'ArrowRight')
  await settleFully(panel)
  expect(popupEntry('menuitemradio', 'Auto (Light)').getAttribute('aria-checked')).toBe('true')
  pressKey(popupEntry('menuitemradio', 'Dark'), 'Enter')
  await settleFully(panel)
  const select = () => comboboxNamed(expectDefined(rows()[0], 'Theme row'), 'Theme')
  expect(rows()).toHaveLength(1)
  expect(select().textContent?.trim()).toBe('Dark')
  expect(modeOf(card)).toBe('Dark')
  expect(getNodeExplicitVariableModeId(graph, frame, theme.id)).toBe(
    graph.variableCollections.get(theme.id)?.modes.find((mode) => mode.name === 'Dark')?.modeId ??
      null
  )

  await chooseOption(panel, select(), 'Auto (Light)')
  expect(rows()).toHaveLength(0)
  expect(modeOf(frame)).toBe('Light')
  // Auto clears the mode the frame set, so what is in it follows the inherited one again.
  expect(getNodeExplicitVariableModeId(graph, frame, theme.id) ?? null).toBeNull()
})
