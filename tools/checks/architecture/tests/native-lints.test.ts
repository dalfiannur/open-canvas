import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import * as v from 'valibot'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

const lintsSchema = v.record(v.string(), v.unknown())
const workspaceSchema = v.object({ workspace: v.object({ lints: lintsSchema }) })
const packageSchema = v.object({ lints: lintsSchema })

describe('native window lints', () => {
  test("match the repository's workspace lints", async () => {
    const root = await resolveWorkspaceRoot(import.meta.dir)
    const [repository, rune] = await Promise.all(
      ['Cargo.toml', 'native/rune/Cargo.toml'].map(async (path) =>
        Bun.TOML.parse(await readFile(join(root, path), 'utf8'))
      )
    )
    const { workspace } = v.parse(workspaceSchema, repository)
    const window = v.parse(packageSchema, rune)

    expect(window.lints).toEqual(workspace.lints)
  })
})
