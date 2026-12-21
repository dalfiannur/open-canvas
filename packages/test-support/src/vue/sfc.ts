import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { compileScript, compileTemplate, parse } from 'vue/compiler-sfc'

const isCustomElement = (tag: string) => tag.startsWith('icon-')

/**
 * Teaches Bun to load Vue single-file components, as the bundlers do with `unplugin-vue`: preload
 * this module (`bunfig.toml`, or `bun --preload`) where tests or a Bun-run server import `.vue`
 * files. Each component compiles once, its template inlined into its setup function. The bundlers
 * resolve `<icon-set-name>` tags to `unplugin-icons` components; here they stay plain elements.
 */
Bun.plugin({
  name: 'vue-sfc',
  setup(build) {
    build.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
      const { descriptor, errors } = parse(await readFile(path, 'utf8'), {
        filename: path,
        templateParseOptions: { isCustomElement }
      })
      const [error] = errors
      if (error) throw error
      const id = createHash('sha256').update(path).digest('hex').slice(0, 8)
      // A component of a template alone has no script to compile: its render function is it.
      if (!descriptor.script && !descriptor.scriptSetup && descriptor.template) {
        const template = compileTemplate({
          source: descriptor.template.content,
          filename: path,
          id,
          compilerOptions: { isCustomElement }
        })
        const [templateError] = template.errors
        if (templateError) throw templateError
        return { contents: `${template.code}\nexport default { render }`, loader: 'js' }
      }
      return {
        contents: compileScript(descriptor, {
          id,
          inlineTemplate: true,
          templateOptions: { compilerOptions: { isCustomElement } }
        }).content,
        loader: 'ts'
      }
    })
  }
})
