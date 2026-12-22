import { strict as assert } from 'node:assert'
import { readFileSync, renameSync } from 'node:fs'

import * as v from 'valibot'

import { getDiscoveryPath } from '@open-pencil/mcp/transport'

import { invokeNative } from '#tests/helpers/tauri/invoke'

const healthSchema = v.pipe(v.string(), v.parseJson(), v.object({ status: v.string() }))

const discoveryFileSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ httpPort: v.number(), authToken: v.string() })
)

const NOT_INSTALLED = 'MCP server is not installed'
const MAX_HIDDEN_COPIES = 5

async function openMCPSettings(): Promise<void> {
  // The platform shortcut is how the existing native settings spec opens Settings.
  await browser.keys([process.platform === 'darwin' ? 'Meta' : 'Control', ','])
  await browser.waitUntil(
    () =>
      browser.execute(() =>
        Boolean(document.querySelector('[data-test-id="app-settings-dialog"]'))
      ),
    { timeout: 10_000, timeoutMsg: 'Settings did not open' }
  )
  await (await $('[data-test-id="settings-section-mcp"]')).click()
  await browser.waitUntil(
    () =>
      browser.execute(() =>
        Boolean(document.querySelector('[data-test-id="settings-mcp-automation-panel"]'))
      ),
    { timeout: 10_000, timeoutMsg: 'MCP settings panel did not render' }
  )
}

function mcpStatus(): Promise<string | null> {
  return browser.execute(
    () =>
      document
        .querySelector<HTMLElement>(
          '[data-test-id="settings-mcp-automation-panel"] [role="status"]'
        )
        ?.textContent?.trim() ?? null
  )
}

function mcpAlert(): Promise<string | null> {
  return browser.execute(
    () =>
      document
        .querySelector<HTMLElement>(
          '[data-test-id="settings-mcp-failure"] [data-slot="alert-heading"]'
        )
        ?.textContent?.trim() ?? null
  )
}

/** Expand the failure disclosure and read the technical payload. */
function mcpFailureDetail(): Promise<string | null> {
  return browser.executeAsync((done) => {
    document
      .querySelector<HTMLElement>('[data-test-id="settings-mcp-failure-details"] button')
      ?.click()
    requestAnimationFrame(() => {
      done(
        document
          .querySelector<HTMLElement>(
            '[data-test-id="settings-mcp-failure-details"] [data-slot="alert-detail"]'
          )
          ?.textContent?.trim() ?? null
      )
    })
  })
}

/** Restart lives in the Local server section header, whether or not the server failed. */
function clickRestart(): Promise<void> {
  return browser.execute(() => {
    document.querySelector<HTMLButtonElement>('[data-test-id="settings-mcp-restart"]')?.click()
  })
}

async function waitForStatus(expected: string): Promise<void> {
  try {
    await browser.waitUntil(async () => (await mcpStatus()) === expected, { timeout: 30_000 })
  } catch {
    throw new Error(
      `MCP status was "${await mcpStatus()}" instead of "${expected}"; ` +
        `alert "${await mcpAlert()}"; detail "${await mcpFailureDetail()}"`
    )
  }
}

describe('native MCP server lifecycle', () => {
  // Native specs share one app process, which remembers the open Settings
  // section. Restore General before closing so the next spec finds it.
  afterEach(async () => {
    await browser.execute(() => {
      document.querySelector<HTMLElement>('[data-test-id="settings-section-general"]')?.click()
      document.querySelector<HTMLElement>('[data-test-id="app-settings-done"]')?.click()
    })
    await browser.waitUntil(
      () => browser.execute(() => !document.querySelector('[data-test-id="app-settings-dialog"]')),
      { timeout: 10_000, timeoutMsg: 'Settings did not close after the MCP spec' }
    )
  })

  it('uses the server it resolves, or reports why it cannot', async () => {
    await browser.waitUntil(
      async () => browser.execute(() => Boolean(window.openPencil?.getStore?.())),
      { timeout: 30_000, timeoutMsg: 'OpenPencil editor did not initialize' }
    )
    await openMCPSettings()

    // The app resolves the binary through the PATH it derives from the login
    // shell, so assert what it resolved rather than injecting a fixture.
    const lookup = await invokeNative<{ available: boolean; path: string | null }>('mcp_lookup')

    if (!lookup.available || !lookup.path) {
      // Without a global install the reason must be the install itself.
      await waitForStatus('Error')
      assert.equal(await mcpAlert(), NOT_INSTALLED)
      return
    }

    // A resolvable binary either becomes healthy, or is refused with a reason.
    await browser.waitUntil(async () => (await mcpStatus()) !== 'Starting', { timeout: 30_000 })
    if ((await mcpStatus()) === 'Error') {
      const detail = await mcpFailureDetail()
      assert.match(
        detail ?? '',
        /requires @open-pencil\/mcp|major\.minor compatibility/,
        `resolved ${lookup.path} but failed without a version explanation: ${detail}`
      )
      return
    }

    await waitForStatus('Running')
    // The app keeps `OPENPENCIL_MCP_*` from the host environment away from the server, so an
    // override cannot move the discovery file: it is at the platform default.
    const discovery = v.parse(discoveryFileSchema, readFileSync(await getDiscoveryPath(), 'utf8'))
    assert.ok(discovery.authToken, 'discovery file omitted the auth token')

    // The spawned server serves the app: real port, real token.
    const health = await fetch(`http://127.0.0.1:${discovery.httpPort}/health`, {
      headers: { authorization: `Bearer ${discovery.authToken}` }
    })
    assert.equal(health.status, 200)
    assert.equal(v.parse(healthSchema, await health.text()).status, 'ok')

    // Hiding the resolved binary must report the missing install, and restoring
    // it must recover without relaunching the app. The lookup falls through to the
    // next copy on the PATH, such as a global install behind the workspace's own
    // `node_modules/.bin`, so every copy it finds is hidden.
    const hidden: { path: string; moved: string }[] = []
    try {
      for (
        let found = lookup;
        found.available && found.path && hidden.length < MAX_HIDDEN_COPIES;
        found = await invokeNative<typeof lookup>('mcp_lookup')
      ) {
        const moved = `${found.path}.native-test-hidden`
        renameSync(found.path, moved)
        hidden.push({ path: found.path, moved })
      }
      await clickRestart()
      await browser.waitUntil(async () => (await mcpAlert()) === NOT_INSTALLED, {
        timeout: 30_000,
        timeoutMsg: `MCP failure alert was not "${NOT_INSTALLED}" after hiding ${hidden.map((copy) => copy.path).join(', ')}`
      })
    } finally {
      for (const { path, moved } of hidden.toReversed()) renameSync(moved, path)
    }

    await clickRestart()
    await waitForStatus('Running')
  })
})
