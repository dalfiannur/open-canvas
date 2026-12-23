import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { bundledNotices } from '#vite-config/third-party-notices'

test('a package’s license folder is not read as its license file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sidecar-notices-'))
  try {
    for (const name of ['folder-only', 'both']) {
      const directory = join(root, 'node_modules', name)
      await mkdir(join(directory, 'LICENSES'), { recursive: true })
      await writeFile(
        join(directory, 'package.json'),
        JSON.stringify({ name, version: '1.0.0', license: 'MIT' })
      )
    }
    await writeFile(join(root, 'node_modules/both/LICENSE'), 'The license of both')

    const notices = bundledNotices(root, [
      'node_modules/folder-only/index.js',
      'node_modules/both/index.js'
    ])

    expect(notices).toContain('The license of both')
    expect(notices).toContain('The package carries no license file.')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
