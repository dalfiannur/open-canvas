import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const TEAL = { r: 0.05, g: 0.55, b: 0.5, a: 1 }

// A document opened from a file gives its variables and modes ids of their own, so they are found
// by name, as a user's design reads them.
test('tokens and main-component edits survive undo', async () => {
  const editor = createEditor()
  const graph = editor.graph
  const pageId = editor.state.currentPageId

  const collection = graph.createCollection('Theme')
  const token = graph.createVariable('Accent', 'COLOR', collection.id, {
    r: 0.9,
    g: 0.2,
    b: 0.2,
    a: 1
  })
  const mode = collection.defaultModeId
  const original = structuredClone(token.valuesByMode[mode])
  editor.updateVariableValue(token.id, mode, TEAL)
  const changed = structuredClone(token.valuesByMode[mode])
  editor.undoAction()
  expect(changed).not.toEqual(original)
  expect(structuredClone(token.valuesByMode[mode])).toEqual(original)

  const component = graph.createNode('COMPONENT', pageId, { name: 'Player' })
  const track = graph.createNode('FRAME', component.id, { name: 'Track' })
  const headline = graph.createNode('TEXT', track.id, { name: 'Artist', text: 'Lumen' })
  const artistOf = (owner: string): SceneNode | undefined => {
    const row = graph.getChildren(owner).find((node) => node.name === 'Track')
    return row && graph.getChildren(row.id).find((node) => node.type === 'TEXT')
  }
  const placed = [100, 400, 700].map((x) =>
    expectDefined(graph.createInstance(component.id, pageId, { x }))
  )
  // An instance that sets a property of its own no longer follows the component's text.
  placed[2].componentPropertyAssignments = { Artist: 'Mine' }
  // Instances that leave Artist at the component's value follow its edits.
  const following = Array.from(graph.getAllNodes()).filter(
    (node) =>
      node.type === 'INSTANCE' &&
      node.componentId === component.id &&
      Object.keys(node.componentPropertyAssignments).length === 0
  )
  // The edit renames the layer, since its name follows its text, so read the layers by id.
  const artistIds = following.map((instance) => artistOf(instance.id)?.id)
  const artists = () => artistIds.map((id) => (id ? graph.getNode(id)?.text : undefined))

  editor.updateNodeWithUndo(headline.id, { text: 'Lumen & friends' }, 'Edit tour artist')
  await editor.loadFontsForNodes([component.id])
  const edited = artists()
  editor.undoAction()
  await editor.loadFontsForNodes([component.id])

  expect(following).toHaveLength(2)
  expect(new Set(edited)).toEqual(new Set(['Lumen & friends']))
  expect(new Set(artists())).toEqual(new Set(['Lumen']))
})
