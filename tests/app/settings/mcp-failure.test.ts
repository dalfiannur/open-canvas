import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { mcpFailure } from '@/app/automation/mcp/failure'

import { chooseOption, pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  installStorage,
  openSettings,
  openSettingsSection,
  resetSettingsState,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'
import {
  alertNamed,
  disableLocalMCP,
  enableLocalMCP,
  recordCopies,
  setMCPRuntime
} from '#tests/helpers/components/settings-mcp'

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
  setMCPRuntime(null)
  resetSettingsState()
})

/** What a server that never answers its health probe leaves: the development server's startup timeout. */
const TIMEOUT = mcpFailure('timeout', 'http://127.0.0.1:7600/health')

test('MCP startup failures are explained and translated instead of one generic message', async () => {
  setMCPRuntime(TIMEOUT)
  const panel = (mounted = await openSettings('mcp'))

  // The alert carries its own restart action instead of the standalone button.
  const alert = expectDefined(alertNamed('MCP server did not respond in time'))
  expect(alert.textContent).toContain('It did not become ready within the startup timeout.')
  expect(
    testId('settings-mcp-automation-panel').querySelector('[role=alert]')?.textContent
  ).not.toContain('did not become healthy')
  expect(document.querySelectorAll('[data-test-id=settings-mcp-restart]')).toHaveLength(1)

  // The same reason renders from the catalog rather than the raw error text.
  await openSettingsSection(panel, 'general')
  await chooseOption(panel, testId('settings-language'), 'Русский')
  await openSettingsSection(panel, 'mcp')
  const translated = expectDefined(alertNamed('MCP-сервер не ответил вовремя'))
  expect(translated.textContent).toContain('Он не стал готовым за отведённое время.')
})

test('technical details stay collapsed inside the alert and can be copied', async () => {
  setMCPRuntime(TIMEOUT)
  const copies = recordCopies()
  try {
    const panel = (mounted = await openSettings('mcp'))
    expectDefined(testId('settings-mcp-failure'))

    // Collapsed content is unmounted, so the alert announces only summary copy.
    const details = button(document, 'Details')
    expect(details.getAttribute('aria-expanded')).toBe('false')
    expect(
      testId('settings-mcp-failure-details').querySelectorAll('[data-slot="alert-detail"]')
    ).toHaveLength(0)

    pressMouse(details)
    await settleFully(panel)
    expect(details.getAttribute('aria-expanded')).toBe('true')
    expect(
      testId('settings-mcp-failure-details').querySelectorAll('[data-slot="alert-detail"]')
    ).toHaveLength(1)

    pressMouse(button(document, 'Copy details'))
    await settleFully(panel)
    expectDefined(button(document, 'Copied'))
    expect(copies.texts).toHaveLength(1)
    expect(copies.texts[0]).toMatch(/code=(unreachable|timeout)/)
  } finally {
    copies.stop()
  }
})
