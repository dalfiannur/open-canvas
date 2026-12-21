import type { EditorStore } from '@/app/editor/session'

export interface BoundFieldScene {
  componentLayer: string
  componentText: string
  plain: string
  plainText: string
  flag: string
  state: string
  size: string
  mode: string
}

/**
 * Variables of each type, a component with a layer and a text layer, a plain layer and a plain
 * text layer. Selects the plain layer; binding goes through the panel.
 */
export function buildBoundFieldScene(store: EditorStore): BoundFieldScene {
  const { graph } = store
  const pageId = store.state.currentPageId
  const collection = graph.createCollection('Flags')
  const flag = graph.createVariable('show-icon', 'BOOLEAN', collection.id, true)
  const state = graph.createVariable('state', 'STRING', collection.id, 'yes')
  const size = graph.createVariable('size', 'FLOAT', collection.id, 4)
  const button = graph.createNode('COMPONENT', pageId, { name: 'Button', width: 160, height: 48 })
  const badge = graph.createNode('RECTANGLE', button.id, { name: 'Badge', width: 24, height: 24 })
  const caption = graph.createNode('TEXT', button.id, {
    name: 'Caption',
    text: 'Buy',
    y: 24,
    width: 80,
    height: 20
  })
  const note = graph.createNode('TEXT', pageId, {
    name: 'Note',
    text: 'Note',
    x: 400,
    width: 80,
    height: 20
  })
  const plain = graph.createNode('RECTANGLE', pageId, {
    name: 'Plain',
    x: 300,
    width: 48,
    height: 48
  })
  store.select([plain.id])
  return {
    componentLayer: badge.id,
    componentText: caption.id,
    plain: plain.id,
    plainText: note.id,
    flag: flag.id,
    state: state.id,
    size: size.id,
    mode: collection.defaultModeId
  }
}

/** What decides a layer field: the layer's value, its variable, and its component property. */
export function layerBinding(store: EditorStore, id: string, field: 'VISIBLE' | 'TEXT') {
  const node = store.graph.getNode(id)
  return {
    visible: node?.visible,
    text: node?.text,
    variable: node?.boundVariables[field === 'VISIBLE' ? 'visible' : 'text'],
    property: node?.componentPropertyReferences.find((item) => item.field === field)?.propertyId
  }
}
