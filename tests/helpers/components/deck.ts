import { defineComponent, h } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'
import SlideNotes from '@/components/slides/SlideNotes.vue'
import SlidesPanel from '@/components/slides/SlidesPanel.vue'

import {
  animateNewBox,
  openDeckSlides,
  slideBuild,
  slideOrder
} from '#tests/helpers/canvas/deck-store'
import { dragEvent, settleLayers } from '#tests/helpers/components/layers'
import type { MountedComponent } from '#tests/helpers/components/mount'

/**
 * A new document made a deck whose sections hold `sections` slides each, as New slides starts one
 * and Shift+S adds to it. Returns the store and the slides' IDs in the deck's order.
 */
export function createDeck(sections: readonly number[]): { store: EditorStore; ids: string[] } {
  const store = createEditorStore()
  return { store, ids: openDeckSlides(store, sections) }
}

/** The deck's slide IDs by section, in order. */
export const deckOrder = slideOrder

/** The deck's slide names by section, which are their numbers. */
export function deckNames(store: EditorStore): string[][] {
  return deckOrder(store).map((row) => row.map((id) => store.graph.getNode(id)?.name ?? ''))
}

/** Animates a new box onto a slide on a click, and returns its ID. */
export function addAnimatedBox(store: EditorStore, slideId: string, name = 'Box'): string {
  return animateNewBox(store, slideId, name)
}

/** Animates a new box out of `parentId` on a click, and returns its ID. */
export function addExitingBox(store: EditorStore, parentId: string): string {
  const box = store.graph.createNode('RECTANGLE', parentId, {
    name: 'Leaving',
    x: 120,
    y: 0,
    width: 40,
    height: 40
  })
  store.addLayerAnimations([box.id])
  store.setLayerAnimations([box.id], (current) => ({ ...current, phase: 'OUT' }))
  return box.id
}

/** Moves a layer onto a slide at `x`, `y`. */
export function placeOnSlide(
  store: EditorStore,
  layerId: string,
  slideId: string,
  at: Vector
): void {
  store.graph.reparentNode(layerId, slideId)
  store.graph.updateNode(layerId, at)
}

/** A slide's build in play order: each animated layer's name, style, and trigger. */
export const animations = slideBuild

/** A slide of the deck, which exists. */
export function slideNode(store: EditorStore, id: string): SceneNode {
  const node = store.graph.getNode(id)
  if (!node) throw new Error(`No slide ${id}`)
  return node
}

/** The height and width of a row the filmstrip or the build list lays out; happy-dom lays out none. */
const ROW = { width: 200, height: 50 }

/** Gives each row a box of its own, one under the other, so a drop knows which half it is over. */
export function layOutRows(rows: readonly HTMLElement[]): void {
  rows.forEach((row, index) => {
    row.getBoundingClientRect = () => new DOMRect(0, index * ROW.height, ROW.width, ROW.height)
  })
}

/**
 * Drags the row `source` onto the row `target` and drops it `at` from the target's top left
 * corner, as a mouse does. Both rows were laid out with `layOutRows`. A row that drags by a
 * handle takes the drag only where the pointer is over it, which happy-dom cannot hit-test: pass
 * the handle as `grab` to put the pointer over it.
 */
export async function dragRowOnto(
  panel: Pick<MountedComponent, 'settle'>,
  source: HTMLElement,
  target: HTMLElement,
  at: Vector,
  grab?: Element
): Promise<void> {
  const transfer = new DataTransfer()
  const from = source.getBoundingClientRect()
  const hit = document.elementsFromPoint
  if (grab) document.elementsFromPoint = () => [grab]
  try {
    source.dispatchEvent(dragEvent('dragstart', transfer, from.x + 20, from.y + 10))
  } finally {
    document.elementsFromPoint = hit
  }
  const to = target.getBoundingClientRect()
  const point = { x: to.x + at.x, y: to.y + at.y }
  target.dispatchEvent(dragEvent('dragenter', transfer, point.x, point.y))
  target.dispatchEvent(dragEvent('dragover', transfer, point.x, point.y))
  await settleLayers(panel)
  target.dispatchEvent(dragEvent('drop', transfer, point.x, point.y))
  await settleLayers(panel)
}

/** The filmstrip, the speaker notes, and the Design panel, as a deck's editor lays them out. */
export const DeckChrome = defineComponent({
  setup() {
    return () => h('div', [h(SlidesPanel), h(SlideNotes), h(DesignPanel)])
  }
})
