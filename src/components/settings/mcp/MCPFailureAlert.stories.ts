import { expect, userEvent, within } from 'storybook/test'

import type { MCPFailure, MCPFailureCode } from '@/app/automation/mcp/failure'

import preview from '#storybook/preview'

import MCPFailureAlert from './MCPFailureAlert.vue'

/** One representative failure per reason, mirroring what each path records. */
const TIMEOUT_DETAIL = 'no health response from http://127.0.0.1:7600/health'

const reasons: Record<MCPFailureCode, MCPFailure> = {
  outdated: { code: 'outdated', detail: '0.15.1' },
  'permission-denied': {
    code: 'permission-denied',
    detail: 'shell command openpencil-mcp-http not allowed by ACL'
  },
  exited: { code: 'exited', detail: 'code=1 signal=null Error: Cannot find module' },
  'port-in-use': { code: 'port-in-use', detail: '7600' },
  timeout: { code: 'timeout', detail: TIMEOUT_DETAIL },
  rejected: { code: 'rejected', detail: 'HTTP 401' },
  malformed: { code: 'malformed', detail: 'HTTP 200' },
  unreachable: { code: 'unreachable', detail: 'http://127.0.0.1:7600/mcp' },
  unknown: { code: 'unknown', detail: 'Failed to fetch' }
}

const meta = preview
  .type<{
    args: {
      failure: MCPFailure
      restarting: boolean
    }
  }>()
  .meta({
    title: 'App/Settings/MCP/Failure Alert',
    component: MCPFailureAlert,
    args: { failure: reasons.timeout, restarting: false },
    render: (args) => ({
      components: { MCPFailureAlert },
      setup: () => ({ args }),
      template: `
      <div class="max-w-xl bg-panel p-4 text-surface">
        <MCPFailureAlert :failure="args.failure" :restarting="args.restarting" />
      </div>`
    })
  })

export const StartupTimeout = meta.story()

/** An older server the person runs, where the app cannot start its own: they update it. */
export const Outdated = meta.story({
  args: { failure: reasons.outdated },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/The running MCP server is v0\.15\.1/)).toBeVisible()
    await expect(canvas.getByText(/npm i -g @open-pencil\/mcp@/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Copy prompt for your agent' })).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Restart MCP server' })).toBeNull()
    // The running version is already in the guidance, so it is not repeated under Details.
    await expect(canvas.queryByRole('button', { name: 'Details' })).toBeNull()
  }
})

/** A rejected token is fixed by restarting, so the alert offers Restart as its action. */
export const RejectedToken = meta.story({
  args: { failure: reasons.rejected },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: 'Restart MCP server' })).toBeVisible()
  }
})
export const Restarting = meta.story({ args: { failure: reasons.rejected, restarting: true } })
export const Unreachable = meta.story({ args: { failure: reasons.unreachable } })
export const PortInUse = meta.story({ args: { failure: reasons['port-in-use'] } })

/** Every reason side by side: copy, guidance, and whether detail is offered. */
export const AllReasons = meta.story({
  render: () => ({
    components: { MCPFailureAlert },
    setup: () => ({ failures: Object.values(reasons) }),
    template: `
      <div class="flex max-w-xl flex-col gap-3 bg-panel p-4 text-surface">
        <MCPFailureAlert v-for="failure in failures" :key="failure.code" :failure="failure" />
      </div>`
  })
})

export const DetailsExpandOnDemand = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Collapsed payloads stay unmounted, so the alert announces only its summary.
    await expect(canvas.queryByText(TIMEOUT_DETAIL)).toBeNull()
    const trigger = canvas.getByRole('button', { name: 'Details' })
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(trigger)
    await expect(canvas.getByText(TIMEOUT_DETAIL)).toBeVisible()
  }
})
