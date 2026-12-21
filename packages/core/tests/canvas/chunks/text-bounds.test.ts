import { afterEach, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
import { expectDefined } from '@open-pencil/test-support/assert'

import { RenderChunkIndex } from '#core/canvas/renderer/chunks'
import { installTextInkMeasurer } from '#core/text/ink'

const releases: Array<() => void> = []

afterEach(() => {
  for (const release of releases.splice(0)) release()
})

/** Measures every text by `ink` and records which texts were measured, in order. */
function measureBy(ink: (id: string) => VisualBounds | null | undefined): string[] {
  const measured: string[] = []
  releases.push(
    installTextInkMeasurer((node) => {
      measured.push(node.id)
      return ink(node.id)
    })
  )
  return measured
}

/** The texts measured, each once, in the order they were first measured. */
const distinct = (measured: readonly string[]) => [...new Set(measured)]

/** A card 200 × 100 at `x`, holding a text at its top left corner and a rectangle. */
function addCard(graph: SceneGraph, pageId: string, x: number) {
  const card = graph.createNode('FRAME', pageId, {
    x,
    y: 0,
    width: 200,
    height: 100,
    clipsContent: false
  })
  const text = graph.createNode('TEXT', card.id, {
    x: 10,
    y: 10,
    width: 100,
    height: 20,
    text: 'Hi'
  })
  graph.createNode('RECTANGLE', card.id, { x: 10, y: 50, width: 50, height: 20 })
  return { card, text }
}

function sceneWithCards(...xs: number[]) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const cards = xs.map((x) => addCard(graph, page.id, x))
  return { graph, pageId: page.id, cards }
}

const viewportOver = (x: number) => ({ minX: x, minY: 0, maxX: x + 200, maxY: 100 })
/** A clock that reads 5 ms later at every reading. */
function steppedNow() {
  let time = 0
  return () => (time += 5)
}

describe('chunk bounds of text', () => {
  test('a build takes a text by its box and measures no glyph', () => {
    const { graph, pageId, cards } = sceneWithCards(0)
    // Ink reaching 20 px above the card, past its top edge.
    const measured = measureBy(() => ({ minX: 0, minY: -30, maxX: 100, maxY: 20 }))

    const { index } = RenderChunkIndex.build(graph, pageId)

    expect(measured).toEqual([])
    const chunk = expectDefined(index.getChunksForNode(cards[0].card.id)[0], 'card chunk')
    expect(chunk.holdsText).toBe(true)
    expect(chunk.minY).toBe(0)
    expect(index.hasUnmeasuredText()).toBe(true)
    index.dispose()
  })

  test('a chunk without text has nothing to measure', () => {
    const graph = new SceneGraph()
    const page = expectDefined(graph.getPages()[0], 'page')
    graph.createNode('RECTANGLE', page.id, { x: 0, y: 0, width: 50, height: 50 })
    const measured = measureBy(() => undefined)

    const { index } = RenderChunkIndex.build(graph, page.id)

    expect(index.hasUnmeasuredText()).toBe(false)
    expect(
      index.measureText(graph, viewportOver(0), { now: steppedNow(), remainingMs: 100 })
    ).toEqual([])
    expect(measured).toEqual([])
    index.dispose()
  })

  test('ink past a chunk is reported, and bounds follow once the chunk is updated', () => {
    const { graph, pageId, cards } = sceneWithCards(0)
    measureBy(() => ({ minX: 0, minY: -30, maxX: 100, maxY: 20 }))
    const { index } = RenderChunkIndex.build(graph, pageId)
    const chunk = expectDefined(index.getChunksForNode(cards[0].card.id)[0], 'card chunk')

    const grown = index.measureText(graph, viewportOver(0), { now: steppedNow(), remainingMs: 100 })

    expect(grown.map((entry) => entry.id)).toEqual([chunk.id])
    expect(index.hasUnmeasuredText()).toBe(false)
    // Reporting changes nothing: the caller drops the picture and the tiles, then updates.
    expect(chunk.minY).toBe(0)
    index.updateNode(graph, cards[0].card.id)
    // The text's top is at y 10 in the card, and its ink reaches 30 above that.
    expect(chunk.minY).toBe(-20)
    expect(index.search({ minX: 0, minY: -25, maxX: 200, maxY: -15 }).map((hit) => hit.id)).toEqual(
      [chunk.id]
    )
    index.dispose()
  })

  test('ink inside a chunk keeps its bounds and is not reported', () => {
    const { graph, pageId, cards } = sceneWithCards(0)
    measureBy(() => ({ minX: 0, minY: 0, maxX: 40, maxY: 12 }))
    const { index } = RenderChunkIndex.build(graph, pageId)
    const chunk = expectDefined(index.getChunksForNode(cards[0].card.id)[0], 'card chunk')
    const before = { minX: chunk.minX, minY: chunk.minY, maxX: chunk.maxX, maxY: chunk.maxY }

    const grown = index.measureText(graph, viewportOver(0), { now: steppedNow(), remainingMs: 100 })

    expect(grown).toEqual([])
    expect(index.hasUnmeasuredText()).toBe(false)
    expect({ minX: chunk.minX, minY: chunk.minY, maxX: chunk.maxX, maxY: chunk.maxY }).toEqual(
      before
    )
    index.dispose()
  })

  test('measures the viewport first, and one chunk at least per call however small the budget', () => {
    const { graph, pageId, cards } = sceneWithCards(0, 1000, 2000)
    const measured = measureBy(() => null)
    const { index } = RenderChunkIndex.build(graph, pageId)
    const budget = { now: steppedNow(), remainingMs: 1 }

    // The viewport shows the last card only.
    index.measureText(graph, viewportOver(2000), budget)
    expect(distinct(measured)).toEqual([cards[2].text.id])

    index.measureText(graph, viewportOver(2000), budget)
    index.measureText(graph, viewportOver(2000), budget)
    expect(distinct(measured)).toEqual([cards[2].text.id, cards[0].text.id, cards[1].text.id])
    expect(index.hasUnmeasuredText()).toBe(false)
    index.dispose()
  })

  test('chunks built again after a structural change are measured again', () => {
    const { graph, pageId, cards } = sceneWithCards(0)
    measureBy(() => null)
    const { index } = RenderChunkIndex.build(graph, pageId)
    index.measureText(graph, viewportOver(0), { now: steppedNow(), remainingMs: 100 })
    expect(index.hasUnmeasuredText()).toBe(false)

    index.rebuildTop(graph, pageId, cards[0].card.id)

    expect(index.hasUnmeasuredText()).toBe(true)
    index.dispose()
  })

  test('a chunk updated for an edit is measured by that update, not twice', () => {
    const { graph, pageId, cards } = sceneWithCards(0)
    const measured = measureBy(() => null)
    const { index } = RenderChunkIndex.build(graph, pageId)

    index.updateNode(graph, cards[0].card.id)
    expect(index.hasUnmeasuredText()).toBe(false)
    const afterUpdate = measured.length

    index.measureText(graph, viewportOver(0), { now: steppedNow(), remainingMs: 100 })
    expect(measured.length).toBe(afterUpdate)
    index.dispose()
  })
})
