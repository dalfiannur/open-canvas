import type { SceneNode } from '@opencanvas/scene-graph'
import { withShaderPaints, type ShaderPaint } from '@opencanvas/scene-graph/shaders'

/**
 * The layer's plugin data with `shaders` set, keeping the entries its fills, strokes, and Shader
 * effects show, whichever of them was set first.
 */
export function withLayerShaders(
  o: Partial<SceneNode>,
  shaders: readonly ShaderPaint[]
): SceneNode['pluginData'] {
  return withShaderPaints(
    { pluginData: o.pluginData ?? [] },
    [...(o.fills ?? []), ...(o.strokes ?? [])],
    shaders,
    o.effects ?? []
  )
}
