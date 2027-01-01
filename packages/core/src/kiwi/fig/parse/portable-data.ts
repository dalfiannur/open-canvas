import type { ColorProfile, SceneNode, Variable, VariableCollection } from '@opencanvas/scene-graph'

export interface PortableSceneGraphData {
  rootId: string
  nodes: Array<[string, SceneNode]>
  images: Array<[string, Uint8Array]>
  variables: Array<[string, Variable]>
  variableCollections: Array<[string, VariableCollection]>
  documentColorSpace: ColorProfile
}
