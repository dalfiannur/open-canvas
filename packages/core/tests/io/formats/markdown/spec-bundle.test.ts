import { expect, test } from 'bun:test'

import { readSpecBundle } from '@open-pencil/comark'
import { createSpecNode, renderSpecMarkdown } from '@open-pencil/core/specs'
import { SceneGraph } from '@open-pencil/scene-graph'

import { BUILTIN_IO_FORMATS, IORegistry } from '#core/io'

const io = new IORegistry(BUILTIN_IO_FORMATS)

test('exporting a spec as a bundle saves its Markdown, token values, and instances drawn as images', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const colors = graph.createCollection('Bundle')
  graph.createVariable('color/bundle', 'COLOR', colors.id, { r: 0, g: 0.5, b: 0, a: 1 })
  graph.createNode('COMPONENT', page.id, {
    name: 'Badge',
    x: 900,
    width: 60,
    height: 24,
    fills: [{ type: 'SOLID', color: { r: 0.2, g: 0.4, b: 1, a: 1 }, opacity: 1, visible: true }]
  })
  const spec = createSpecNode(graph, page.id)
  const markdown =
    '# Brand\n\nPrimary is :token{name="color/bundle"}.\n\n::instance{component="Badge"}\n::\n'
  await renderSpecMarkdown(graph, spec.id, markdown)

  const result = await io.exportContent('spec', {
    graph,
    target: { scope: 'node', nodeId: spec.id }
  })

  expect(result).toMatchObject({ format: 'spec', extension: 'spec.json' })
  if (typeof result.data !== 'string') throw new Error('Expected the bundle as text')
  const bundle = readSpecBundle(result.data)
  if (!bundle.ok) throw new Error(bundle.error)
  expect(bundle.bundle.markdown).toBe(markdown)
  expect(bundle.bundle.tokens['color/bundle']).toEqual({ text: '#008000', color: '#008000' })
  const [image] = Object.values(bundle.bundle.instances)
  expect(image).toMatch(/^data:image\/png;base64,/)
})
