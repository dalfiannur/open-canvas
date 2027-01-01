import { beforeAll } from 'bun:test'

import { sceneNodeToKiwi, FigBlobTable } from '@opencanvas/fig/node-change'
import { initCodec } from '@opencanvas/kiwi/fig/codec'
import type { SceneGraph } from '@opencanvas/scene-graph'

beforeAll(async () => {
  await initCodec()
})

export function pageId(graph: SceneGraph) {
  return graph.getPages()[0].id
}

export const ROOT_GUID = { sessionID: 1, localID: 0 }

export function toKiwi(node: ReturnType<SceneGraph['createNode']>, graph: SceneGraph) {
  return sceneNodeToKiwi(node, ROOT_GUID, 0, { value: 100 }, graph, new FigBlobTable())
}
