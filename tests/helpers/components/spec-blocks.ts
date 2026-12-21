import { defineComponent, h, shallowRef } from 'vue'

import { recordedSpecMarkdown } from '@open-pencil/core/specs'
import { fontManager } from '@open-pencil/core/text'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'
import SpecInsertMenu from '@/components/spec/SpecInsertMenu.vue'

import { until } from '#tests/helpers/components/libraries'
import { installDom, type MountedComponent } from '#tests/helpers/components/mount'
import { openToolCanvas, type ToolCanvas } from '#tests/helpers/components/tool-canvas'
import { loadCanvasResources } from '#tests/helpers/libraries/pixels'

export interface SpecState {
  id: string
  x: number
  y: number
  /** The Markdown its blocks recorded, which a block typed into records once Comark wrote it. */
  markdown: string
  /** Each block's kind and the text its layer shows, in order. */
  blocks: { id: string; kind: string; text: string }[]
}

/** The page's specs, the last placed last, with their Markdown and blocks. */
export function pageSpecs(store: EditorStore): SpecState[] {
  return store.graph
    .getChildren(store.state.currentPageId)
    .filter((node) => node.type === 'SPEC')
    .map((spec) => ({
      id: spec.id,
      x: spec.x,
      y: spec.y,
      markdown: recordedSpecMarkdown(store.graph, spec),
      blocks: store.graph.getChildren(spec.id).map((layer) => ({
        id: layer.id,
        kind: readSpecBlock(layer)?.kind ?? '',
        text:
          layer.type === 'TEXT'
            ? layer.text
            : (store.graph.getChildren(layer.id).find((child) => child.type === 'TEXT')?.text ?? '')
      }))
    }))
}

export function lastSpec(store: EditorStore): SpecState {
  return expectDefined(pageSpecs(store).at(-1), 'spec')
}

/** Waits until the last spec's recorded Markdown reads `markdown`: Comark writes it after typing. */
export function untilMarkdown(
  panel: Pick<MountedComponent, 'settle'>,
  store: EditorStore,
  markdown: string
): Promise<void> {
  return until(panel, () => pageSpecs(store).at(-1)?.markdown === markdown, `Markdown ${markdown}`)
}

/** The page point of a spec block's first line, `x` units in from its left. */
export function blockPoint(store: EditorStore, specId: string, index: number, x = 40): Vector {
  const block = expectDefined(store.graph.getChildren(specId).at(index), `block ${index}`)
  const at = store.graph.getAbsolutePosition(block.id)
  return { x: at.x + x, y: at.y + 12 }
}

/**
 * Installs the test window for specs. A spec lays its blocks out in the faces it draws them in,
 * which a window would send down a browser's paths no test can serve, so they load first.
 */
export async function installSpecDom(): Promise<void> {
  await loadCanvasResources()
  for (const [family, style] of [
    ['Inter', 'Regular'],
    ['Inter', 'Medium'],
    ['Inter', 'Bold'],
    ['Inter', 'SemiBold'],
    ['Inter', 'Black'],
    ['Inter', 'Regular Italic'],
    ['Roboto Mono', 'Regular']
  ] as const)
    await fontManager.loadFont(family, style)
  installDom()
}

/**
 * A canvas over a new document with the Design panel and the menu a `/` opens beside it, as the
 * editor lays them out; specs are placed with `placeSpec`.
 */
export async function openSpecCanvas(): Promise<{ store: EditorStore; canvas: ToolCanvas }> {
  const store = createEditorStore()
  const surface = shallowRef<HTMLCanvasElement | null>(null)
  const canvas = await openToolCanvas(
    store,
    defineComponent({
      setup() {
        return () =>
          h('div', [
            h(DesignPanel),
            h(SpecInsertMenu, { canvas: surface.value, view: store.state })
          ])
      }
    })
  )
  surface.value = canvas.canvas
  await canvas.settle()
  return { store, canvas }
}

/** Places a spec of `markdown` with its top-left at a page point, as dropping a file places one. */
export async function placeSpec(
  store: EditorStore,
  markdown: string,
  at: Vector = { x: 0, y: 0 }
): Promise<SpecState> {
  await store.placeSpecMarkdown(store.state.currentPageId, at, markdown)
  store.clearSelection()
  return lastSpec(store)
}
