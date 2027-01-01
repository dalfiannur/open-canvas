import { expect, setDefaultTimeout, test } from 'bun:test'

import { open } from '#core-tests/helpers/fig/archive'

import { exportFigFile, populateAllFigPages } from '@opencanvas/core/io/formats/fig'
import { readSpecMarkdown } from '@opencanvas/core/specs'
import { initCodec } from '@opencanvas/kiwi/fig/codec'
import { SceneGraph } from '@opencanvas/scene-graph'

import { createSpec, writeSpecMarkdown } from '#core/opencanvas-api/specs'

setDefaultTimeout(60_000)

test("a spec edited in a document opened from a .fig saves its blocks' own records", async () => {
  await initCodec()
  const source = new SceneGraph()
  const spec = await createSpec(source, source.getPages()[0].id, '# Placeholder\n')
  const graph = await open(await exportFigFile(source))
  populateAllFigPages(graph)

  // The heading keeps its layer and changes; the paragraph is a layer of its own, new.
  await writeSpecMarkdown(graph, spec.id, '# Changed\n\nA new paragraph\n')
  const reopened = await open(await exportFigFile(graph))
  populateAllFigPages(reopened)
  const saved = reopened.getNode(spec.id)
  if (!saved) throw new Error('The spec was not saved')
  expect(await readSpecMarkdown(reopened, saved)).toBe('# Changed\n\nA new paragraph\n')
})
