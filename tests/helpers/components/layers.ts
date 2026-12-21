import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import LayerTree from '@/components/LayerTree/LayerTree.vue'

import { wait } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/** What the layers list measures in a browser; happy-dom lays nothing out, so it reads zero. */
const VIEWPORT = { width: 240, height: 600 }
const VIEWPORT_ID = 'layers-scroll'

/** A row's height: the list lays rows out one after the other, a row to each `data-index`. */
const ROW = 24

const SIZES = ['offsetWidth', 'offsetHeight', 'clientWidth', 'clientHeight'] as const

/**
 * Gives the layers list a size, which its virtualizer needs to list any row. Call it after
 * `installDom`; the returned function puts the page's elements back, for `afterAll`.
 */
export function sizeLayersViewport(): () => void {
  const proto = HTMLElement.prototype
  const saved = SIZES.map((name) => [name, Object.getOwnPropertyDescriptor(proto, name)] as const)
  for (const [name, descriptor] of saved) {
    Object.defineProperty(proto, name, {
      configurable: true,
      get(this: HTMLElement) {
        if (this.getAttribute('data-test-id') === VIEWPORT_ID) {
          return name.endsWith('Width') ? VIEWPORT.width : VIEWPORT.height
        }
        return descriptor?.get?.call(this) ?? 0
      }
    })
  }
  const measure = Object.getOwnPropertyDescriptor(proto, 'getBoundingClientRect')
  const inherited = Element.prototype.getBoundingClientRect
  Object.defineProperty(proto, 'getBoundingClientRect', {
    configurable: true,
    value(this: HTMLElement) {
      const index = this.getAttribute('data-index')
      if (index !== null && this.hasAttribute('data-node-id')) {
        return new DOMRect(0, Number(index) * ROW, VIEWPORT.width, ROW)
      }
      if (this.getAttribute('data-test-id') === VIEWPORT_ID) {
        return new DOMRect(0, 0, VIEWPORT.width, VIEWPORT.height)
      }
      return (measure?.value ?? inherited).call(this)
    }
  })
  return () => {
    if (measure) Object.defineProperty(proto, 'getBoundingClientRect', measure)
    else Reflect.deleteProperty(proto, 'getBoundingClientRect')
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(proto, name, descriptor)
      else Reflect.deleteProperty(proto, name)
    }
  }
}

/** Mounts the layers panel in a tab of `store`. */
export function mountLayers(store?: EditorStore): Promise<MountedComponent> {
  return mountInStore(LayerTree, {}, store)
}

/** The list the rows scroll in. */
export function layersScroll(root: ParentNode): HTMLElement {
  return expectDefined(
    root.querySelector<HTMLElement>(`[data-test-id="${VIEWPORT_ID}"]`),
    'layers list'
  )
}

/** Scrolls the list to `top`, as the mouse wheel does. */
export async function scrollLayers(panel: MountedComponent, top: number): Promise<void> {
  const scroller = layersScroll(panel.root)
  scroller.scrollTop = top
  scroller.dispatchEvent(new Event('scroll'))
  await settleLayers(panel)
}

/** The layer rows the list shows, top to bottom (not the pinned row). */
export function layerRows(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-test-id="layers-item"]')].filter(
    (row) => !row.closest('[data-test-id="layers-sticky-row"]')
  )
}

/** The names the list shows, top to bottom. */
export function layerNames(root: ParentNode): string[] {
  return layerRows(root).map((row) => row.textContent.trim())
}

/** The row of layer `id`, or undefined while the list shows none for it. */
export function layerRow(root: ParentNode, id: string): HTMLElement | undefined {
  return (
    root.querySelector<HTMLElement>(
      `[data-node-id="${id}"]:not([data-test-id="layers-sticky-row"]) [data-test-id="layers-item"]`
    ) ?? undefined
  )
}

/** The pinned row over the top of the list, if one is pinned. */
export function stickyRow(root: ParentNode): HTMLElement | undefined {
  return root.querySelector<HTMLElement>('[data-test-id="layers-sticky-row"]') ?? undefined
}

/** The rows the list shows as selected. */
export function selectedRows(root: ParentNode): HTMLElement[] {
  return layerRows(root).filter((row) => row.hasAttribute('data-selected'))
}

interface Modifiers {
  shiftKey?: boolean
  metaKey?: boolean
  ctrlKey?: boolean
}

/** Lets Vue patch, then the task the list's rows are rebuilt and measured in. */
export async function settleLayers(panel: Pick<MountedComponent, 'settle'>): Promise<void> {
  await panel.settle()
  await wait(0)
  await panel.settle()
}

/** A click on `target`, with the modifier keys held, as the mouse presses it. */
export async function clickLayer(
  panel: MountedComponent,
  target: Element,
  modifiers: Modifiers = {}
): Promise<void> {
  target.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...modifiers })
  )
  await settleLayers(panel)
}

/** A double-click on `target`: the two clicks, then the event the row renames on. */
export async function dblclickLayer(panel: MountedComponent, target: Element): Promise<void> {
  await clickLayer(panel, target)
  await clickLayer(panel, target)
  target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0 }))
  // The rename input takes its focus on the next tick.
  await settleLayers(panel)
}

/** The input a row renames in, if one is open. */
export function renameInput(root: ParentNode): HTMLInputElement | undefined {
  return root.querySelector<HTMLInputElement>('[data-test-id="layers-item-input"]') ?? undefined
}

/** The row the pointer is over: the rectangle it takes in the list, as the layers list lays it out. */
function rowBounds(row: Element): DOMRect {
  const holder = expectDefined(row.closest<HTMLElement>('[data-node-id]'), 'row holder')
  return holder.getBoundingClientRect()
}

export function dragEvent(type: string, transfer: DataTransfer, x: number, y: number): DragEvent {
  const event = new DragEvent(type, { bubbles: true, cancelable: true })
  // The browser hands the event its transfer and place; the window's drag events carry neither.
  Object.defineProperties(event, {
    dataTransfer: { value: transfer },
    clientX: { value: x },
    clientY: { value: y }
  })
  return event
}

/** A layer drag in progress: held over a row, until it is dropped or let go. */
export interface LayerDrag {
  /** Moves the pointer over `row`, `at` from its top left corner. */
  over(row: Element, at: Vector): Promise<void>
  /** Lets go over `row`, at the point the pointer was last moved to. */
  drop(row: Element): Promise<void>
}

/** Picks up the layer shown by `source` as the mouse drags its row. */
export function dragLayer(panel: MountedComponent, source: Element): LayerDrag {
  const transfer = new DataTransfer()
  const from = rowBounds(source)
  // A drag starts on the draggable element itself: the row's holder, which the browser names.
  const holder = expectDefined(source.closest('[data-node-id]'), 'row holder')
  holder.dispatchEvent(dragEvent('dragstart', transfer, from.x + 80, from.y + 12))
  let last = { x: 0, y: 0 }
  return {
    async over(row, at) {
      const bounds = rowBounds(row)
      last = { x: bounds.x + at.x, y: bounds.y + at.y }
      row.dispatchEvent(dragEvent('dragenter', transfer, last.x, last.y))
      row.dispatchEvent(dragEvent('dragover', transfer, last.x, last.y))
      await settleLayers(panel)
    },
    async drop(row) {
      row.dispatchEvent(dragEvent('drop', transfer, last.x, last.y))
      await settleLayers(panel)
    }
  }
}
