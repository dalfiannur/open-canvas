import type { Color } from '@open-pencil/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/session'

/** The selected layer as an instance: its component, that component's name, and its texts. */
export function selectedInstance(store: EditorStore) {
  const [id] = store.state.selectedIds
  const node = id ? store.graph.getNode(id) : undefined
  if (!node) return null
  const component = node.componentId ? store.graph.getNode(node.componentId) : undefined
  return {
    id: node.id,
    type: node.type,
    parentId: node.parentId,
    componentId: node.componentId,
    componentName: component?.name ?? null,
    texts: store.graph
      .getChildren(node.id)
      .filter((child) => child.type === 'TEXT')
      .map((child) => child.text)
  }
}

/** Whether each library the document uses is turned on. */
export function enabledLibraryStates(store: EditorStore): boolean[] {
  return [...store.graph.enabledLibraries.values()].map((binding) => binding.enabled)
}

/** The names of the components whose instances fill an instance's slots, in order. */
export function slotComponentNames(store: EditorStore, instanceId: string): string[] {
  return store.graph.getChildren(instanceId).flatMap((frame) =>
    store.graph.getChildren(frame.id).flatMap((child) => {
      const component = child.componentId ? store.graph.getNode(child.componentId) : undefined
      return component ? [component.name] : []
    })
  )
}

/** The components the document's instances are of, by name, in the order the graph holds them. */
export function instanceComponentNames(store: EditorStore): string[] {
  return [...store.graph.getAllNodes()].flatMap((node) => {
    if (node.type !== 'INSTANCE' || !node.componentId) return []
    return [store.graph.getNode(node.componentId)?.name ?? '']
  })
}

/** Adds an instance of `componentId` to the first slot of `instanceId`, as its slot row does. */
export function fillFirstSlot(store: EditorStore, instanceId: string, componentId: string): void {
  const [slot] = store.graph.getChildren(instanceId)
  if (!slot) throw new Error('The instance has no slot')
  store.addInstanceToSlot(slot.id, componentId)
  store.select([instanceId])
}

/** Adds a component named `name` to the page in view, painted `fill` where given. */
export function addComponent(store: EditorStore, name: string, fill?: Color): string {
  return store.graph.createNode('COMPONENT', store.state.currentPageId, {
    name,
    componentKey: name.toLowerCase().replaceAll(' ', '-'),
    width: 80,
    height: 32,
    fills: fill ? [{ type: 'SOLID', color: fill, opacity: 1, visible: true }] : []
  }).id
}

/** Where the document finds the library `libraryId`. */
export function libraryLocation(store: EditorStore, libraryId: string) {
  return store.graph.enabledLibraries.get(libraryId)?.location ?? null
}
