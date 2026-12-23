import { describe, expect, test } from 'bun:test'

import { codingAgentSetupPrompt } from '@/app/ai/agents/setup/prompt'

describe('coding agent setup prompt', () => {
  test('tells Cursor to install from its guide and to start and sign in with cursor-agent', () => {
    const prompt = codingAgentSetupPrompt('cursor', true)
    expect(prompt).toContain(
      'If `cursor-agent` is not on my PATH, install Cursor from https://cursor.com/docs/cli/installation'
    )
    expect(prompt).toContain('which cursor-agent')
    expect(prompt).toContain('`cursor-agent login`')
  })

  test('gives an npm-installed agent its install command', () => {
    expect(codingAgentSetupPrompt('gemini-cli', true)).toContain(
      'install it: `npm i -g @google/gemini-cli`'
    )
  })

  test('asks to install the MCP server only where the app cannot run its own', () => {
    expect(codingAgentSetupPrompt('codex', true)).not.toMatch(
      /openpencil-mcp-http|@open-pencil\/mcp/
    )
    const manual = codingAgentSetupPrompt('codex', false)
    expect(manual).toContain('npm i -g @open-pencil/mcp@')
    expect(manual).toContain('which openpencil-mcp-http')
  })

  test('gives Antigravity CLI the installer for the platform', () => {
    const macOS = codingAgentSetupPrompt('antigravity', true, 'Mozilla/5.0 (Macintosh)')
    const windows = codingAgentSetupPrompt('antigravity', true, 'Mozilla/5.0 (Windows NT 10.0)')
    expect(macOS).toContain(
      'install it: `curl -fsSL https://antigravity.google/cli/install.sh | bash`'
    )
    expect(windows).toContain('install it: `irm https://antigravity.google/cli/install.ps1 | iex`')
  })
})
