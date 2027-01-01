import { expect, test } from 'bun:test'

import { FigmaAPI } from '@opencanvas/core/figma-api'
import { OpenCanvasAPI } from '@opencanvas/core/opencanvas-api'
import { readSpecMarkdown } from '@opencanvas/core/specs'
import { SceneGraph } from '@opencanvas/scene-graph'
import { MAX_SPEC_SOURCE_LENGTH } from '@opencanvas/scene-graph/specs'

test('edit_spec refuses to draw over a block typed into while Comark read the spec', async () => {
  const graph = new SceneGraph()
  const opencanvas = new OpenCanvasAPI(new FigmaAPI(graph))
  const spec = await opencanvas.createSpec('# Title\n\nBody\n')
  const body = graph.getChildren(spec.id)[1]
  const editing = opencanvas.editSpecMarkdown(spec, '# Title', '# Heading')
  // Typed while the edit waits on Comark.
  graph.updateNode(body.id, { text: 'Revised body', styleRuns: [] })
  expect(editing).rejects.toThrow('changed while it was edited')
  await editing.catch(() => undefined)
  const node = graph.getNode(spec.id)
  if (!node) throw new Error('Missing spec')
  expect(await readSpecMarkdown(graph, node)).toBe('# Title\n\nRevised body\n')
})

test('a spec of Markdown past the limit is refused before it is placed', async () => {
  const graph = new SceneGraph()
  const opencanvas = new OpenCanvasAPI(new FigmaAPI(graph))
  const before = graph.getChildren(graph.getPages()[0].id).length
  expect(opencanvas.createSpec('x'.repeat(MAX_SPEC_SOURCE_LENGTH + 1))).rejects.toThrow('at most')
  await opencanvas.createSpec('x'.repeat(MAX_SPEC_SOURCE_LENGTH + 1)).catch(() => undefined)
  expect(graph.getChildren(graph.getPages()[0].id)).toHaveLength(before)
})
