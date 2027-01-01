import { describe, expect, test } from 'bun:test'

import { openCollabRoom, type RoomEditor } from '#collab/room/session'

import { SceneGraph } from '@open-pencil/scene-graph'
import { createMemoryRooms } from '@open-pencil/test-support/collab/memory-transport'

/** An editor of its own graph that only shows what the room sends. */
function viewer(graph = new SceneGraph()): RoomEditor & { name: string } {
  const editor = {
    graph,
    name: 'Untitled',
    isReadOnly: () => true,
    onEditorEvent: () => () => undefined,
    requestRender: () => undefined,
    refreshVariables: () => undefined,
    refreshDocumentSettings: () => undefined,
    get currentPageId() {
      return graph.getPages()[0]?.id ?? graph.rootId
    },
    switchPage: async () => undefined,
    get documentName() {
      return editor.name
    },
    setDocumentName(name: string) {
      editor.name = name
    },
    onDocumentRenamed: () => () => undefined
  }
  return editor
}

describe('openCollabRoom', () => {
  test('a peer that only views receives the room’s document and its name', async () => {
    const rooms = createMemoryRooms()
    const source = new SceneGraph()
    const page = source.getPages()[0]
    if (!page) throw new Error('Expected a page')
    source.createNode('RECTANGLE', page.id, { name: 'Card' })
    const owner = viewer(source)
    owner.name = 'Launch'
    const sharer = openCollabRoom({ roomId: 'room', editor: owner, joinRoom: rooms.join })
    sharer.shareDocument()

    const guest = viewer()
    const watcher = openCollabRoom({ roomId: 'room', editor: guest, joinRoom: rooms.join })
    await rooms.settle()

    expect(watcher.hasDocument()).toBe(true)
    expect(guest.graph.rootId).toBe(source.rootId)
    expect([...guest.graph.getAllNodes()].some((node) => node.name === 'Card')).toBe(true)
    expect(guest.name).toBe('Launch')

    watcher.dispose()
    sharer.dispose()
  })
})
