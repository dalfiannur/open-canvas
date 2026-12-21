import { join } from 'node:path'

import { repoPath } from '../paths'

/**
 * Teaches Bun the `~icons/<set>/<name>` imports that `unplugin-icons` serves the bundlers: each
 * becomes a component drawing an empty `<svg data-icon="<set>/<name>">`, so tests mount the app's
 * components without the icon sets. Bun's runtime plugins cannot resolve a pattern, only names,
 * so the names come from the app and package sources. Preload it beside `./sfc`.
 */
const root = repoPath()
const specifier = /['"`](~icons\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+)['"`]/g

const names = new Set<string>()
const files: string[] = []
for (const pattern of ['src/**/*.{ts,vue}', 'packages/*/src/**/*.{ts,vue}']) {
  for (const file of new Bun.Glob(pattern).scanSync({ cwd: root })) files.push(file)
}
await Promise.all(
  files.map(async (file) => {
    const source = await Bun.file(join(root, file)).text()
    if (!source.includes('~icons/')) return
    for (const match of source.matchAll(specifier)) if (match[1]) names.add(match[1])
  })
)

Bun.plugin({
  name: 'icons',
  setup(build) {
    for (const name of names) {
      build.module(name, async () => {
        const { h } = await import('vue')
        return {
          exports: {
            default: { name: 'Icon', render: () => h('svg', { 'data-icon': name.slice(7) }) }
          },
          loader: 'object'
        }
      })
    }
  }
})
