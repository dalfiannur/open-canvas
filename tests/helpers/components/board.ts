import { defineComponent, h, nextTick, ref, type Ref } from 'vue'

import { colorToHex } from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import SelectionToolbar from '@/components/figjam/SelectionToolbar.vue'

import type { CanvasInput } from '#tests/helpers/components/canvas-input'
import { openPopup, settleFully } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/** A board, as New board starts one: a FigJam page of #F5F5F5 whose panels have closed. */
export async function boardStore(): Promise<EditorStore> {
  const store = createEditorStore()
  store.setDocumentKind('board')
  store.state.pageColor = { r: 245 / 255, g: 245 / 255, b: 245 / 255, a: 1 }
  // A document opens with the panels its kind starts with, which a watcher of the store applies.
  await nextTick()
  return store
}

export interface StickyNoteSetup {
  x: number
  y: number
  text?: string
  author?: string
  color?: Color
}

/** Adds notes centred on page points, the last one placed last, and returns their ids. */
export function addStickyNotes(store: EditorStore, notes: StickyNoteSetup[]): string[] {
  return notes.map((spec) => {
    const note = store.createStickyNote(store.state.currentPageId, spec)
    const [body, author] = store.graph.getChildren(note.id)
    if (!body || !author) throw new Error('A sticky note has a body and an author')
    store.graph.updateNode(body.id, { text: spec.text ?? '' })
    store.graph.updateNode(author.id, { text: spec.author ?? '' })
    if (spec.color) store.setStickyColor([note.id], spec.color)
    store.runLayoutForNode(note.id)
    return note.id
  })
}

/** A layer's first fill as `#rrggbb`. */
export function fillHex(store: EditorStore, id: string): string {
  const fill = expectDefined(store.graph.getNode(id), 'layer').fills[0]
  return colorToHex(fill?.color ?? { r: 0, g: 0, b: 0, a: 1 }).toLowerCase()
}

/** The first fill of the selected layer as 0–255 RGB, or null when it has none. */
export function selectedFill(store: EditorStore): number[] | null {
  const [id] = store.state.selectedIds
  const color = id ? store.graph.getNode(id)?.fills[0]?.color : undefined
  return color ? [color.r, color.g, color.b].map((channel) => Math.round(channel * 255)) : null
}

/** The page's layer types, bottom to top. */
export function pageLayerTypes(store: EditorStore): string[] {
  return store.graph.getChildren(store.state.currentPageId).map((node) => node.type)
}

export interface ToolbarOnCanvas {
  panel: MountedComponent
  /** Whether something else owns the selection's surroundings, as a drag does. */
  hidden: Ref<boolean>
  /** The toolbar over the selection, or null while it is not shown. */
  toolbar(): HTMLElement | null
  /** The menu of the toolbar that is open, not one still closing. */
  openMenu(): HTMLElement | null
  /** Opens the menu of the toolbar button marked `data-property`. */
  open(property: string): Promise<void>
}

/**
 * FigJam's selection toolbar over `store`'s canvas, as the editor canvas places it. Its `hidden`
 * is what the canvas input says: pass `canvas` to follow that input's drag.
 */
export async function mountToolbar(
  store: EditorStore,
  canvas?: CanvasInput
): Promise<ToolbarOnCanvas> {
  const surface = canvas?.canvas ?? document.createElement('canvas')
  if (!canvas) document.body.append(surface)
  const hidden = ref(false)
  const Host = defineComponent({
    setup() {
      return () =>
        h(SelectionToolbar, {
          canvas: surface,
          view: store.state,
          hidden: hidden.value || !!canvas?.input.drag.value
        })
    }
  })
  const panel = await mountInStore(Host, {}, store)
  await settleFully(panel)
  const mounted: ToolbarOnCanvas = {
    panel,
    hidden,
    toolbar: () => document.querySelector<HTMLElement>('[data-test-id=selection-toolbar]'),
    openMenu: () => document.querySelector<HTMLElement>('[data-menu][data-state=open]'),
    async open(property) {
      const trigger = expectDefined(
        document.querySelector<HTMLElement>(`[data-property=${JSON.stringify(property)}]`),
        `toolbar button ${property}`
      )
      await openPopup(panel, trigger)
    }
  }
  return mounted
}

/** The swatch or option named `name` of the open toolbar menu. */
export function menuChoice(menu: ParentNode, role: 'radio' | 'menuitemradio', name: string) {
  const found = [...menu.querySelectorAll<HTMLElement>(`[role=${role}]`)].find(
    (element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === name
  )
  return expectDefined(found, `${role} ${name}`)
}
