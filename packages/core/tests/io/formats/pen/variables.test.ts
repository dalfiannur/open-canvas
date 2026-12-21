import { expect, test } from 'bun:test'

import { IORegistry, penFormat } from '@open-pencil/core/io'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'

const io = new IORegistry([penFormat])

test('imported .pen variable colors and fonts read like literal values', async () => {
  const { graph } = await io.readDocument({
    name: 'pen-variables.pen',
    data: new Uint8Array(await Bun.file(repoPath('tests/fixtures/pen-variables.pen')).arrayBuffer())
  })

  // `literal` spells its font and color out, `plain` refers to `$name`, `dashed` to `$--name`.
  expect(
    ['literal-text', 'plain-text', 'dashed-text'].map((id) => getNodeOrThrow(graph, id).fontFamily)
  ).toEqual(['Noto Naskh Arabic', 'Noto Naskh Arabic', 'Noto Naskh Arabic'])

  const literal = getNodeOrThrow(graph, 'literal').fills
  expect(literal).toHaveLength(1)
  for (const id of ['plain', 'dashed']) {
    expect(getNodeOrThrow(graph, id).fills).toEqual(literal)
  }
})
