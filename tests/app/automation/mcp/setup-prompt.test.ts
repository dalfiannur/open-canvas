import { describe, expect, test } from 'bun:test'

import { mcpServerSetupPrompt } from '@/app/automation/mcp/setup-prompt'

describe('MCP server setup prompt', () => {
  test('asks the agent to update the running server to the version that matches the app', () => {
    const prompt = mcpServerSetupPrompt({ code: 'outdated', detail: '0.15.1' })
    expect(prompt).toContain('`npm i -g @open-pencil/mcp@0.0.0-test`')
    expect(prompt).toContain('`openpencil-mcp-http --version` prints 0.0.0-test')
    expect(prompt).toContain('found version 0.15.1 running')
  })
})
