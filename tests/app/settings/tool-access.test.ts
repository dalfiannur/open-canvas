import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { aiToolOverrides, disabledAITools } from '@/app/ai/tools/preferences'
import { disabledMCPTools } from '@/app/automation/mcp/preferences'
import { mcpToolAccessOpen } from '@/app/automation/tool-access/settings/use'
import { settingsDialogOpen } from '@/app/settings/dialog'

import { pressKey, pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  controlNamed,
  fieldLabelled,
  fill,
  installStorage,
  openSettings,
  resetSettingsState,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'
import { disableLocalMCP, enableLocalMCP } from '#tests/helpers/components/settings-mcp'

const TOOL = 'convert_to_components'

beforeAll(async () => {
  await installDom()
  installStorage()
  enableLocalMCP()
})
afterAll(async () => {
  disableLocalMCP()
  uninstallStorage()
  await uninstallDom()
})

let mounted: MountedComponent | undefined
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
  aiToolOverrides.value = {}
  disabledMCPTools.value = []
  mcpToolAccessOpen.value = false
  resetSettingsState()
})

function toolSwitch(): HTMLElement {
  return controlNamed('switch', TOOL)
}

function resetButtons(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-settings-reset]')]
}

/** Closes the window with Escape and opens it again, on another page. */
async function reopen(
  panel: MountedComponent,
  section: 'tools' | 'mcp'
): Promise<MountedComponent> {
  pressKey(testId('app-settings-dialog'), 'Escape')
  await settleFully(panel)
  expect(settingsDialogOpen.value).toBe(false)
  panel.unmount()
  return (mounted = await openSettings(section))
}

test("the AI's tools on Tool access and MCP's on the MCP page stay independent", async () => {
  let panel = (mounted = await openSettings('tools'))

  // The built-in AI starts without it; the local MCP server offers it.
  await fill(panel, fieldLabelled('Search tools'), TOOL)
  expect(toolSwitch().getAttribute('data-state')).toBe('unchecked')
  pressMouse(toolSwitch())
  await settleFully(panel)
  expect(disabledAITools.value).not.toContain(TOOL)

  panel = await reopen(panel, 'mcp')
  pressMouse(testId('settings-mcp-tool-access'))
  await settleFully(panel)
  await fill(panel, fieldLabelled('Search tools'), TOOL)
  expect(toolSwitch().getAttribute('data-state')).toBe('checked')
  pressMouse(toolSwitch())
  await settleFully(panel)
  expect(disabledMCPTools.value).toEqual([TOOL])

  // Each list keeps its own choice when the window is opened again.
  panel = await reopen(panel, 'tools')
  await fill(panel, fieldLabelled('Search tools'), TOOL)
  expect(toolSwitch().getAttribute('data-state')).toBe('checked')
  expect(resetButtons()).toHaveLength(1)
  pressMouse(expectDefined(resetButtons()[0]))
  await settleFully(panel)
  expect(toolSwitch().getAttribute('data-state')).toBe('unchecked')
  // Back at the defaults, there is nothing left to reset.
  expect(resetButtons()).toHaveLength(0)

  panel = await reopen(panel, 'mcp')
  pressMouse(testId('settings-mcp-tool-access'))
  await settleFully(panel)
  await fill(panel, fieldLabelled('Search tools'), TOOL)
  expect(toolSwitch().getAttribute('data-state')).toBe('unchecked')
  expect(resetButtons()).toHaveLength(1)
  pressMouse(expectDefined(resetButtons()[0]))
  await settleFully(panel)
  expect(toolSwitch().getAttribute('data-state')).toBe('checked')
  expect(resetButtons()).toHaveLength(0)
})
