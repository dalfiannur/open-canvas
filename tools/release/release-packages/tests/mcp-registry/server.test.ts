import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  MCP_PACKAGE_DIRECTORY,
  npmVersionURL,
  releaseServer,
  serverVersionURL
} from '#release/mcp-registry/server'

import { resolveWorkspaceRoot } from '@opencanvas/package-artifacts-tools'

const server = {
  name: 'io.github.dalfiannur/opencanvas-mcp',
  description: 'Design tools',
  packages: [{ registryType: 'npm', identifier: '@opencanvas/mcp', transport: { type: 'stdio' } }]
}
const manifest = {
  name: '@opencanvas/mcp',
  version: '1.2.3',
  mcpName: 'io.github.dalfiannur/opencanvas-mcp'
}
const json = (value: unknown) => JSON.stringify(value)

describe('releaseServer', () => {
  test('names the release version for the entry and its npm package', () => {
    const entry = releaseServer(json(server), json(manifest))
    expect(entry.version).toBe('1.2.3')
    expect(entry.packages[0]).toMatchObject({ identifier: '@opencanvas/mcp', version: '1.2.3' })
    expect(entry).toMatchObject({ description: 'Design tools' })
  })

  test('keeps the hosted endpoints beside the package', () => {
    const remotes = [{ type: 'streamable-http', url: 'https://design.example.test/mcp' }]
    expect(releaseServer(json({ ...server, remotes }), json(manifest))).toMatchObject({ remotes })
  })

  test('refuses an mcpName the registry entry does not have', () => {
    expect(() =>
      releaseServer(json(server), json({ ...manifest, mcpName: 'io.github.dalfiannur/other' }))
    ).toThrow('does not match')
  })

  test('refuses an entry for another npm package', () => {
    expect(() =>
      releaseServer(json(server), json({ ...manifest, name: '@opencanvas/cli' }))
    ).toThrow('not @opencanvas/cli')
  })

  test('names the file that is not valid', () => {
    expect(() => releaseServer('{', json(manifest))).toThrow('server.json is invalid')
    expect(() => releaseServer(json(server), json({ name: '@opencanvas/mcp' }))).toThrow(
      'package.json is invalid'
    )
  })

  test('accepts the committed server.json with the MCP package manifest', async () => {
    const directory = join(await resolveWorkspaceRoot(import.meta.dir), MCP_PACKAGE_DIRECTORY)
    const packageText = await readFile(join(directory, 'package.json'), 'utf8')
    const entry = releaseServer(await readFile(join(directory, 'server.json'), 'utf8'), packageText)
    expect(entry.name).toBe('io.github.dalfiannur/opencanvas-mcp')
  })
})

test('serverVersionURL escapes the slash in the entry name', () => {
  expect(serverVersionURL('io.github.dalfiannur/opencanvas-mcp', '1.2.3')).toBe(
    'https://registry.modelcontextprotocol.io/v0.1/servers/io.github.dalfiannur%2Fopencanvas-mcp/versions/1.2.3'
  )
})

test('npmVersionURL names the version npm serves for a scoped package', () => {
  expect(npmVersionURL('@opencanvas/mcp', '0.18.0')).toBe(
    'https://registry.npmjs.org/@opencanvas/mcp/0.18.0'
  )
})
