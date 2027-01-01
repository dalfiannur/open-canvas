import type { Editor } from '@opencanvas/core'
import type { HandlePosition } from '@opencanvas/core/geometry'
import type { SceneNode } from '@opencanvas/scene-graph'
import { selectionPlacement } from '@opencanvas/scene-graph/coordinate'
import { layerResizes } from '@opencanvas/scene-graph/generated'
import { enforcedAspectRatio } from '@opencanvas/scene-graph/layout'
import { collectResizeDescendants, createResizeSnapshot } from '@opencanvas/scene-graph/resize'

import { getHitHandleByMatrix } from '#vue/shared/input/geometry'
import type { DragResize } from '#vue/shared/input/types'

/** A resize of `node` from `handle`, holding the drag-start state every step scales from. */
export function createResizeDrag(
  node: SceneNode,
  handle: HandlePosition,
  cx: number,
  cy: number,
  editor: Editor
): DragResize {
  const snap = createResizeSnapshot(node)
  return {
    type: 'resize',
    handle,
    startX: cx,
    startY: cy,
    origRect: { x: node.x, y: node.y, width: node.width, height: node.height },
    nodeId: node.id,
    origVectorNetwork: snap.vectorNetwork,
    origFillGeometry: snap.fillGeometry,
    origStrokeGeometry: snap.strokeGeometry,
    origDerivedTextGlyphs: snap.derivedTextGlyphs,
    origStrokes: snap.strokes,
    origTextPathData: snap.textPathData,
    origTextPathBox: snap.textPathBox,
    origKeyframeTracks: snap.keyframeTracks,
    origChildren: collectResizeDescendants(editor.graph, node.id),
    lockedAspectRatio: enforcedAspectRatio(node),
    appliedRect: { x: node.x, y: node.y, width: node.width, height: node.height },
    origPlacement: selectionPlacement(node, editor.graph)
  }
}

export function tryStartResize(cx: number, cy: number, editor: Editor): DragResize | null {
  for (const id of editor.state.selectedIds) {
    const node = editor.graph.getNode(id)
    // A sticky note only scales, from its corners; see `tryStartStickyScale`. A connector is
    // shaped by its ends.
    if (!node || node.locked || !layerResizes(node)) continue
    const handleResult = getHitHandleByMatrix(
      cx,
      cy,
      node,
      editor.graph,
      editor.renderer?.zoom,
      editor.state.rotationPreview
    )
    if (handleResult) return createResizeDrag(node, handleResult.handle, cx, cy, editor)
  }
  return null
}
