import type { Editor } from '@opencanvas/core'
import { VISIBILITY_VARIABLE_TYPES, variableTruthy } from '@opencanvas/scene-graph/variables'

import { useOpenCanvasBindingProvider } from '#vue/controls/binding-provider/opencanvas'
import type { BindingTarget } from '#vue/controls/binding-provider/types'

/** Whether a variable shows the layer: a boolean as it is, text unless it reads as false. */
function resolveVisibility(editor: Editor, id: string, target?: BindingTarget) {
  return variableTruthy(
    target
      ? editor.graph.resolveVariableForNode(target.nodeId, id)
      : editor.graph.resolveVariable(id)
  )
}

/** Binds a layer's visibility to a boolean or text variable, as Figma's layer panel does. */
export function useVisibilityBindingProvider() {
  return useOpenCanvasBindingProvider<boolean>({
    types: VISIBILITY_VARIABLE_TYPES,
    resolve: resolveVisibility
  })
}
