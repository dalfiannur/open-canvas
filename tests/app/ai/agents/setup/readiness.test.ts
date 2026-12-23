import { describe, expect, test } from 'bun:test'

import { createAgentDiscovery } from '@/app/ai/agents/setup/discovery'
import type { AgentLookup } from '@/app/ai/agents/setup/native'
import { AgentSetupError, assertPiReady } from '@/app/ai/agents/setup/readiness'

function discovery(lookup: () => Promise<AgentLookup>, enabled = true) {
  return createAgentDiscovery({ enabled, lookup, install: async () => undefined })
}

function installed(versions: AgentLookup['versions'] = {}, ...commands: string[]) {
  return async (): Promise<AgentLookup> => ({
    searchPath: '/test/bin',
    versions,
    executables: Object.fromEntries(commands.map((command) => [command, `/test/bin/${command}`]))
  })
}

async function problem(lookup: () => Promise<AgentLookup>) {
  try {
    await assertPiReady(discovery(lookup))
    return null
  } catch (error) {
    if (error instanceof AgentSetupError) return error.problem
    throw error
  }
}

describe('assertPiReady', () => {
  test('lets a chat start when the companion matches the app', async () => {
    const lookup = installed({ '@open-pencil/harness': '0.0.2' }, 'openpencil-harness')
    expect(await problem(lookup)).toBeNull()
  })

  test('names the missing or mismatched companion', async () => {
    expect(await problem(installed())).toBe('companion-missing')
    expect(
      await problem(installed({ '@open-pencil/harness': '0.12.0' }, 'openpencil-harness'))
    ).toBe('companion-outdated')
  })

  test('does not block a chat when the computer cannot be checked', async () => {
    expect(
      await problem(async () => {
        throw new Error('lookup failed')
      })
    ).toBeNull()
    await assertPiReady(discovery(installed(), false))
  })
})
