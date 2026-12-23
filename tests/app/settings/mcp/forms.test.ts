import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { webmcpMode } from '@/app/automation/webmcp/preferences'
import {
  mcpConnectionSettings,
  mcpConnectionSettingsSnapshot,
  replaceMCPConnectionSettings,
  type MCPConnectionSettings
} from '@/app/integrations/mcp'

import { chooseOption, pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button, comboboxNamed } from '#tests/helpers/components/query'
import {
  accessibleDescription,
  closeSettings,
  fieldLabelled,
  fill,
  installStorage,
  maybeTestId,
  openSettings,
  pageText,
  resetSettingsState,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'
import { disableLocalMCP, enableLocalMCP } from '#tests/helpers/components/settings-mcp'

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
let connections: MCPConnectionSettings
beforeEach(() => {
  connections = mcpConnectionSettingsSnapshot()
})
afterEach(async () => {
  replaceMCPConnectionSettings(connections)
  mounted?.unmount()
  mounted = undefined
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
  webmcpMode.value = 'off'
  resetSettingsState()
})

async function press(panel: MountedComponent, target: Element): Promise<void> {
  pressMouse(target)
  await settleFully(panel)
}

const alertDialogs = () => document.querySelectorAll('[role=alertdialog]').length

test('MCP settings separate access controls and discard cancelled drafts', async () => {
  const panel = (mounted = await openSettings('mcp'))
  expect(document.body.textContent).toContain('Local server')
  await press(panel, testId('settings-mcp-tool-access'))
  await fill(panel, fieldLabelled('Search tools'), 'no-such-mcp-tool')
  expect(pageText()).toContain('No tools match your search.')
  // The tool list opens over the MCP page; its breadcrumb leads back.
  await press(panel, testId('settings-editor-back'))
  const access = comboboxNamed(document.body, 'Browser agent access')
  expect(access.textContent?.trim()).toBe('Off')
  await chooseOption(panel, access, 'Inspect')
  expect(pageText()).toContain('Agents can inspect the document but cannot change it.')
  await press(panel, button(document.body, 'Add connection'))
  expect(pageText()).toContain('Enable in the AI chat')
  expect(pageText()).toContain('Use bearer authentication')
  await press(panel, fieldLabelled('Use bearer authentication'))
  await fill(panel, fieldLabelled('Bearer token'), 'test-only-discarded-token')
  await press(panel, button(document.body, 'Cancel'))
  await press(panel, button(document.body, 'Add connection'))
  await press(panel, fieldLabelled('Use bearer authentication'))
  expect(fieldLabelled('Bearer token').value).toBe('')
  await press(panel, button(document.body, 'Cancel'))
  await closeSettings(panel)

  // Opened again, the choice is still there.
  panel.unmount()
  mounted = await openSettings('mcp')
  expect(comboboxNamed(document.body, 'Browser agent access').textContent?.trim()).toBe('Inspect')
  expect(webmcpMode.value).toBe('inspect')
})

test('MCP connection forms validate, retain invalid drafts and reset dirty state', async () => {
  const panel = (mounted = await openSettings('mcp'))
  await press(panel, button(document.body, 'Add connection'))
  const name = fieldLabelled('Connection name')
  const url = fieldLabelled('MCP server URL')
  const save = () => button(document.body, 'Save')
  await press(panel, save())
  expect(name.getAttribute('aria-invalid')).toBe('true')
  expect(url.getAttribute('aria-invalid')).toBe('true')
  expect(accessibleDescription(name)).toMatch(/This field is required\./)
  expect(document.activeElement).toBe(name)
  await fill(panel, name, 'open-pencil')
  await fill(panel, url, 'http://example.com/mcp')
  await press(panel, save())
  expect(url.getAttribute('aria-invalid')).toBe('true')
  await fill(panel, url, 'https://example.com/mcp')
  await press(panel, fieldLabelled('Use bearer authentication'))
  const token = fieldLabelled('Bearer token')
  await fill(panel, token, 'test-only-unsaved-token')
  await press(panel, save())
  expect(accessibleDescription(name)).toMatch(/Choose a unique name/)
  expect(name.value).toBe('open-pencil')
  expect(token.value).toBe('test-only-unsaved-token')
  await fill(panel, name, 'Valid connection')
  await settleFully(panel)
  expect(name.getAttribute('aria-invalid')).toBe('false')
  await press(panel, button(document.body, 'Cancel'))
  await press(panel, button(document.body, 'Add connection'))
  expect(fieldLabelled('Connection name').value).toBe('')
  expect(fieldLabelled('Connection name').getAttribute('aria-invalid')).toBe('false')
  await fill(panel, fieldLabelled('Connection name'), 'Temporary')
  await press(panel, testId('settings-section-tools'))
  expect(alertDialogs()).toBe(1)
  await press(panel, button(document.body, 'Keep editing'))
  await fill(panel, fieldLabelled('Connection name'), '')
  await press(panel, testId('settings-section-tools'))
  expect(alertDialogs()).toBe(0)
  await press(panel, testId('settings-section-mcp'))
  await press(panel, button(document.body, 'Add connection'))
  await fill(panel, fieldLabelled('Connection name'), 'Saved connection')
  await fill(panel, fieldLabelled('MCP server URL'), 'https://example.com/mcp')
  await press(panel, button(document.body, 'Save'))
  expect(maybeTestId('settings-section-mcp')).not.toBeNull()
  expect(mcpConnectionSettings.value.connections.map((connection) => connection.name)).toContain(
    'Saved connection'
  )
})
