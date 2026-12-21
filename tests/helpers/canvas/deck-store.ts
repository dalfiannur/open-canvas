import type { EditorStore } from '@/app/editor/session'

/**
 * What a deck test builds and reads on an editor's store, which both the node-side component
 * tests and the page-side drivers run: the page loads this module from the browser test registry.
 */

/**
 * Makes the store's document a deck whose sections hold `sections` slides each, as New slides
 * starts one and Shift+S adds to it, and returns the slides' IDs in the deck's order.
 */
export function openDeckSlides(store: EditorStore, sections: readonly number[]): string[] {
  store.setDocumentKind('slides')
  const ids: string[] = []
  for (const [index, count] of sections.entries()) {
    for (let slide = 0; slide < count; slide++) {
      const id = store.addSlide(ids.at(-1))
      if (!id) throw new Error('No slide added')
      if (index > 0 && slide === 0) store.moveSlides([id], { type: 'section', before: null })
      ids.push(id)
    }
  }
  store.select([])
  store.focusSlide(null)
  return ids
}

/** The deck's slide IDs by section, in order. */
export function slideOrder(store: EditorStore): string[][] {
  const grid = store.graph
    .getChildren(store.state.currentPageId)
    .find((node) => node.type === 'SLIDE_GRID')
  if (!grid) return []
  return store.graph.getChildren(grid.id).map((row) => [...row.childIds])
}

/** Animates a new box onto a slide on a click, and returns its ID. */
export function animateNewBox(store: EditorStore, slideId: string, name: string): string {
  const box = store.graph.createNode('ELLIPSE', slideId, {
    name,
    x: 200,
    y: 200,
    width: 300,
    height: 300,
    fills: [{ type: 'SOLID', color: { r: 0.2, g: 0.5, b: 1, a: 1 }, opacity: 1, visible: true }]
  })
  store.addLayerAnimations([box.id])
  return box.id
}

/** A slide's build in play order: each animated layer's name, style, and trigger. */
export function slideBuild(
  store: EditorStore,
  slideId: string
): { name: string; style: string; trigger: string }[] {
  const found: { name: string; style: string; trigger: string; order: number }[] = []
  const visit = (id: string) => {
    for (const child of store.graph.getChildren(id)) {
      if (child.animation)
        found.push({
          name: child.name,
          style: child.animation.style,
          trigger: child.animation.trigger,
          order: child.animation.order
        })
      visit(child.id)
    }
  }
  visit(slideId)
  return found
    .sort((a, b) => a.order - b.order)
    .map(({ name, style, trigger }) => ({ name, style, trigger }))
}
