import type { ComponentPropertyReference } from '@open-pencil/scene-graph'
import { withListingPart, type BehaviourTransition } from '@open-pencil/scene-graph/behaviours'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'

import { solid } from '#tests/helpers/canvas/paints'

const slot = (propertyId: string): ComponentPropertyReference[] => [
  { propertyId, field: 'SLOT_CONTENT' }
]

/** The plugin data that marks a menu's label and separator, which no one chooses. */
const LISTING = {
  label: withListingPart({ pluginData: [] }, 'label'),
  separator: withListingPart({ pluginData: [] }, 'separator')
}

/**
 * A Switch set whose State=On and State=Off variants differ, and an Off instance below it,
 * either on the page or inside a frame, as a settings row holds one. The set is selected.
 */
export function createSwitch(store: EditorStore, { nested = false } = {}) {
  const graph = store.graph
  const pageId = store.state.currentPageId
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name: 'Switch',
    x: 120,
    y: 120,
    width: 200,
    height: 80,
    componentPropertyDefinitions: [
      {
        id: 'state',
        name: 'State',
        type: 'VARIANT',
        defaultValue: 'Off',
        variantOptions: ['On', 'Off']
      }
    ]
  })
  const variant = (value: string, index: number, on: boolean) => {
    const component = graph.createNode('COMPONENT', set.id, {
      name: `State=${value}`,
      x: 20 + index * 90,
      y: 20,
      width: 56,
      height: 32,
      cornerRadius: 16,
      fills: on ? [solid(0.2, 0.6, 1)] : [solid(0.8, 0.8, 0.85)],
      componentPropertyValues: { State: value }
    })
    graph.createNode('ELLIPSE', component.id, {
      name: 'Knob',
      x: on ? 28 : 4,
      y: 4,
      width: 24,
      height: 24,
      fills: [solid(1, 1, 1)]
    })
    return component
  }
  variant('On', 0, true)
  const off = variant('Off', 1, false)
  const row = nested
    ? graph.createNode('FRAME', pageId, {
        name: 'Settings',
        x: 120,
        y: 260,
        width: 200,
        height: 60
      })
    : undefined
  const instance = expectDefined(
    row
      ? graph.createInstance(off.id, row.id, { x: 12, y: 12 })
      : graph.createInstance(off.id, pageId, { x: 120, y: 260 }),
    'switch instance'
  )
  store.select([set.id])
  return { setId: set.id, offId: off.id, instanceId: instance.id, islandId: row?.id ?? instance.id }
}

/** Makes a Switch set a switch through the store, its value bound to State, without the panel. */
export function setSwitchBehaviour(
  store: EditorStore,
  setId: string,
  { transition }: { transition?: BehaviourTransition } = {}
): void {
  store.setBehaviour(setId, {
    kind: 'switch',
    booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } },
    texts: {},
    numbers: {},
    parts: {},
    transition
  })
}

/**
 * An accordion of two closed items, instances of a set whose variants draw a header part around
 * the trigger and show the content when open, and an instance of the accordion below it.
 */
export function createAccordion(store: EditorStore) {
  const { graph } = store
  const pageId = store.state.currentPageId
  const item = graph.createNode('COMPONENT_SET', pageId, {
    name: 'Question',
    x: 120,
    y: 60,
    width: 520,
    height: 80,
    componentPropertyDefinitions: [
      {
        id: 'open',
        name: 'Open',
        type: 'VARIANT',
        defaultValue: 'Off',
        variantOptions: ['Off', 'On']
      }
    ]
  })
  const variants = new Map<string, string>()
  for (const [index, open] of ['Off', 'On'].entries()) {
    const variant = graph.createNode('COMPONENT', item.id, {
      name: `Open=${open}`,
      x: 10 + index * 260,
      y: 10,
      width: 240,
      height: open === 'On' ? 60 : 28,
      layoutMode: 'VERTICAL',
      componentPropertyValues: { Open: open }
    })
    // The heading row around the trigger, bound as the item's header part.
    const header = graph.createNode('FRAME', variant.id, {
      name: 'Header',
      layoutMode: 'HORIZONTAL',
      width: 240,
      height: 28,
      componentPropertyReferences: slot('header-slot')
    })
    graph.createNode('FRAME', header.id, {
      name: 'Trigger',
      width: 240,
      height: 28,
      fills: [solid(0.9, 0.9, 0.95)],
      componentPropertyReferences: slot('trigger-slot')
    })
    graph.createNode('FRAME', variant.id, {
      name: 'Content',
      width: 240,
      height: 32,
      visible: open === 'On',
      fills: [solid(0.2, 0.4, 1)],
      componentPropertyReferences: slot('content-slot')
    })
    variants.set(open, variant.id)
  }
  store.setBehaviour(item.id, {
    kind: 'collapsible',
    booleans: { open: { propertyId: 'open', on: 'On', off: 'Off' } },
    texts: {},
    numbers: {},
    parts: { header: 'header-slot', trigger: 'trigger-slot', content: 'content-slot' }
  })
  const accordion = graph.createNode('COMPONENT', pageId, {
    name: 'FAQ',
    x: 120,
    y: 180,
    width: 240,
    height: 120,
    layoutMode: 'VERTICAL'
  })
  const items = graph.createNode('FRAME', accordion.id, {
    name: 'Items',
    layoutMode: 'VERTICAL',
    width: 240,
    height: 120,
    componentPropertyReferences: slot('items-slot')
  })
  const closed = expectDefined(variants.get('Off'), 'closed item')
  for (const name of ['Billing', 'Usage']) graph.createInstance(closed, items.id, { name })
  store.setBehaviour(accordion.id, {
    kind: 'accordion',
    booleans: {},
    texts: {},
    numbers: {},
    parts: { items: 'items-slot' }
  })
  const instance = expectDefined(
    graph.createInstance(accordion.id, pageId, { x: 120, y: 340 }),
    'accordion instance'
  )
  return { instanceId: instance.id }
}

export type OverlayKind = 'popover' | 'tooltip' | 'hoverCard' | 'dropdownMenu' | 'select' | 'dialog'

/**
 * An overlay set of `kind` whose Open=On variant draws its content below the trigger, outside
 * the component, and an Off instance in a frame. A select's content holds fruits, and its trigger
 * a label bound to its value; a menu's holds items. The Off variant draws the content hidden, as
 * the shadcn/ui kit does, unless `openOnly`, when only the Open variant draws it.
 */
export function createOverlay(store: EditorStore, kind: OverlayKind, { openOnly = false } = {}) {
  const { graph } = store
  const pageId = store.state.currentPageId
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name: 'Overlay',
    x: 120,
    y: 60,
    width: 400,
    height: 60,
    componentPropertyDefinitions: [
      {
        id: 'open',
        name: 'Open',
        type: 'VARIANT',
        defaultValue: 'Off',
        variantOptions: ['Off', 'On']
      },
      { id: 'value', name: 'Value', type: 'TEXT', defaultValue: 'Pick a fruit' }
    ]
  })
  const variants = new Map<string, string>()
  for (const [index, open] of ['Off', 'On'].entries()) {
    const variant = graph.createNode('COMPONENT', set.id, {
      name: `Open=${open}`,
      x: 10 + index * 200,
      y: 10,
      width: 120,
      height: 28,
      componentPropertyValues: { Open: open }
    })
    const trigger = graph.createNode('FRAME', variant.id, {
      name: 'Trigger',
      width: 120,
      height: 28,
      fills: [solid(0.9, 0.9, 0.95)],
      componentPropertyReferences: slot('trigger-slot')
    })
    graph.createNode('TEXT', trigger.id, {
      name: 'Label',
      text: 'Pick a fruit',
      width: 110,
      height: 20,
      componentPropertyReferences: [{ propertyId: 'value', field: 'TEXT' }]
    })
    variants.set(open, variant.id)
    if (openOnly && open === 'Off') continue
    const content = graph.createNode('FRAME', variant.id, {
      name: 'Content',
      x: 0,
      y: 36,
      width: 120,
      height: 80,
      layoutMode: 'VERTICAL',
      layoutPositioning: 'ABSOLUTE',
      visible: open === 'On',
      fills: [solid(0.2, 0.4, 1)],
      componentPropertyReferences: slot('content-slot')
    })
    // A dialog's title names it.
    if (kind === 'dialog') {
      const title = graph.createNode('FRAME', content.id, {
        name: 'Title',
        width: 120,
        height: 20,
        componentPropertyReferences: slot('title-slot')
      })
      graph.createNode('TEXT', title.id, { name: 'Words', text: 'Fruits', width: 100, height: 20 })
    }
    // A select's items are in its viewport, under a heading that chooses nothing.
    let items = content.id
    if (kind === 'select') {
      graph.createNode('TEXT', content.id, {
        name: 'Heading',
        text: 'Fruits',
        width: 100,
        height: 20
      })
      items = graph.createNode('FRAME', content.id, {
        name: 'Viewport',
        width: 120,
        height: 40,
        layoutMode: 'VERTICAL',
        componentPropertyReferences: slot('viewport-slot')
      }).id
    }
    // A menu's items follow a label and a separator, which choose nothing.
    if (kind === 'dropdownMenu') {
      graph.createNode('TEXT', items, {
        name: 'Heading',
        text: 'Fruits',
        width: 100,
        height: 20,
        pluginData: LISTING.label
      })
      graph.createNode('FRAME', items, {
        name: 'Line',
        width: 120,
        height: 1,
        fills: [solid(0.9, 0.9, 0.95)],
        pluginData: LISTING.separator
      })
    }
    for (const fruit of ['Apple', 'Banana'])
      graph.createNode('TEXT', items, { name: fruit, text: fruit, width: 100, height: 20 })
  }
  // A select's viewport holds its items, and a dialog's title names it.
  const parts: Record<string, string> = { trigger: 'trigger-slot', content: 'content-slot' }
  if (kind === 'select') parts.viewport = 'viewport-slot'
  if (kind === 'dialog') parts.title = 'title-slot'
  store.setBehaviour(set.id, {
    kind,
    booleans: { open: { propertyId: 'open', on: 'On', off: 'Off' } },
    texts: kind === 'select' ? { value: { propertyId: 'value' } } : {},
    numbers: {},
    parts
  })
  const frame = graph.createNode('FRAME', pageId, {
    name: 'Screen',
    x: 120,
    y: 200,
    width: 400,
    height: 240,
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
  })
  graph.createInstance(expectDefined(variants.get('Off'), 'closed variant'), frame.id, {
    x: 20,
    y: 20
  })
  return { frameId: frame.id }
}

/**
 * Moves a control into an overlay's content: an instance of the component `layerId` is an
 * instance of, or of the one instance a frame `layerId` holds, goes into the content of each
 * variant of the overlay `createOverlay` put in `overlayFrameId` that draws content, and the
 * layer `layerId` is removed from the page.
 */
export function moveIntoOverlayContent(
  store: EditorStore,
  { layerId, overlayFrameId, name }: { layerId: string; overlayFrameId: string; name?: string }
): void {
  const { graph } = store
  const mainOf = (id: string) => {
    const layer = graph.getNode(id)
    const instance = layer?.type === 'INSTANCE' ? layer : graph.getChildren(id)[0]
    return expectDefined(instance && graph.getNode(instance.componentId ?? ''), `instance in ${id}`)
  }
  const component = mainOf(layerId)
  const set = expectDefined(graph.getNode(mainOf(overlayFrameId).parentId ?? ''), 'overlay set')
  for (const variant of graph.getChildren(set.id)) {
    const content = graph.getChildren(variant.id).find((child) => child.name === 'Content')
    if (content) graph.createInstance(component.id, content.id, name ? { name } : {})
  }
  graph.deleteNode(layerId)
}

/** The id of the layer named `name` in the main component variant named `variant`. */
export function variantLayerId(store: EditorStore, variant: string, name: string): string {
  const { graph } = store
  const layer = [...graph.getAllNodes()].find(
    (node) =>
      node.name === name &&
      graph.closest(node.id, (each) => each.type === 'COMPONENT')?.name === variant
  )
  return expectDefined(layer, `${name} in ${variant}`).id
}
