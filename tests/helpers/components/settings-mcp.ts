import type { MCPFailure } from '@/app/automation/mcp/failure'
import { mcpRuntime } from '@/app/automation/mcp/runtime'

/** What the dev server defines for the page it serves, which the local MCP server's address comes from. */
const DEV_DEFINES = {
  __OPENPENCIL_LOCAL_AUTOMATION_HTTP_URL__: 'http://127.0.0.1:7650',
  __OPENPENCIL_LOCAL_AUTOMATION_URL__: 'ws://127.0.0.1:7650'
}

/**
 * Makes the local MCP server available to the Settings pages, as a development build does: the
 * browser tests ran against one. `disableLocalMCP` takes it away again.
 */
export function enableLocalMCP(): void {
  process.env.DEV = 'true'
  Object.assign(globalThis, DEV_DEFINES)
}

export function disableLocalMCP(): void {
  delete process.env.DEV
  for (const name of Object.keys(DEV_DEFINES)) Reflect.deleteProperty(globalThis, name)
}

/** Puts the local server's state at rest, or in the failure its startup ended with. */
export function setMCPRuntime(failure: MCPFailure | null): void {
  mcpRuntime.status = failure ? 'error' : 'idle'
  mcpRuntime.failure = failure
}

/** The alert (a live region) whose heading reads `name`: what Playwright's `getByRole('alert', { name })` finds. */
export function alertNamed(name: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role=alert]')].find((alert) => {
    const heading = document.getElementById(alert.getAttribute('aria-labelledby') ?? '')
    return heading?.textContent?.trim() === name
  })
}

/**
 * Takes what copy buttons write to the clipboard: the page has no clipboard API, so a copy goes
 * through the legacy command, which this records. `stop` puts the command back.
 */
export function recordCopies(): { texts: string[]; stop: () => void } {
  const texts: string[] = []
  const original: unknown = Reflect.get(document, 'execCommand')
  Reflect.set(document, 'execCommand', (command: string) => {
    if (command === 'copy') {
      const field = document.querySelector('textarea')
      texts.push(field?.value ?? '')
    }
    return true
  })
  return {
    texts,
    stop: () => {
      Reflect.set(document, 'execCommand', original)
    }
  }
}
