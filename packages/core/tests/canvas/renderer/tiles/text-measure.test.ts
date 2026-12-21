import { afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'

import {
  idleRenderer,
  isUnsettled,
  renderFramesWhile,
  renderUntilSettled,
  steppedClock,
  stillController
} from '#core-tests/canvas/renderer/tiles/helpers'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { RenderChunkPictureCache } from '#core/canvas/renderer/chunks'
import { TileImageCache, TiledSceneController, tileChunks } from '#core/canvas/renderer/tiles'
import { TilePageContent } from '#core/canvas/renderer/tiles/content'
import { fontManager } from '#core/text/font/manager'
import { installTextInkMeasurer } from '#core/text/ink'
import { fontResolver } from '#core/text/resolver'

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

const releases: Array<() => void> = []

afterEach(() => {
  for (const release of releases.splice(0)) release()
})

/**
 * A renderer whose canvas counts as settled for the page's texts: no font is loaded here, so they
 * would stand blocked and a font would be loading, and a page waiting on fonts is not ready to
 * read tiles from.
 */
function settledRenderer(pageId: string) {
  const { renderer } = idleRenderer(ck, pageId)
  renderer.fontsLoaded = true
  const blocked = spyOn(fontManager, 'hasBlockedNodes').mockReturnValue(false)
  const loading = spyOn(fontResolver, 'isLoading').mockReturnValue(false)
  releases.push(() => {
    blocked.mockRestore()
    loading.mockRestore()
  })
  return renderer
}

/** Measures a text by a box reaching `reach` px right of its own, and records which were measured. */
function measureReaching(reach: number): Set<string> {
  const measured = new Set<string>()
  releases.push(
    installTextInkMeasurer((node) => {
      measured.add(node.id)
      return { minX: 0, minY: 0, maxX: node.width + reach, maxY: node.height }
    })
  )
  return measured
}

/** A card 400 × 100 at `y`, its text at 300 within it: the text's box ends at 380, inside the card. */
function addCard(graph: SceneGraph, pageId: string, y: number) {
  const card = graph.createNode('FRAME', pageId, {
    x: 0,
    y,
    width: 400,
    height: 100,
    clipsContent: false
  })
  const text = graph.createNode('TEXT', card.id, {
    x: 300,
    y: 10,
    width: 80,
    height: 20,
    text: 'Hi'
  })
  return { card, text }
}

function sceneWithCards(count: number) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const cards = Array.from({ length: count }, (_, index) => addCard(graph, page.id, index * 150))
  return { graph, pageId: page.id, cards }
}

describe('text measured after the first frame', () => {
  test('tiles an ink reaches into draw the chunk once it is measured', () => {
    const { graph, pageId, cards } = sceneWithCards(1)
    // The ink runs 180 px past the text, to x 560: into the second tile, past the card's edge at 400.
    measureReaching(180)
    const renderer = settledRenderer(pageId)
    const controller = stillController()

    renderUntilSettled(controller, { renderer, graph })

    const ready = expectDefined(controller.readyPageTiles(renderer, graph, pageId), 'ready tiles')
    const chunk = expectDefined(ready.index.getChunksForNode(cards[0].card.id)[0], 'card chunk')
    expect(chunk.maxX).toBe(560)
    const rightTile = { pageId, level: 1, x: 1, y: 0 }
    expect(tileChunks(ready.index, rightTile).map((entry) => entry.id)).toEqual([chunk.id])
  })

  test('the first frame covers the view while text remains to measure, and later frames finish it', () => {
    const { graph, pageId } = sceneWithCards(20)
    const measured = measureReaching(0)
    const { renderer } = idleRenderer(ck, pageId)
    const clock = steppedClock()
    clock.step = 1
    const controller = new TiledSceneController({ now: clock.now })
    const inputs = { renderer, graph }

    const first = renderFramesWhile(controller, inputs, 0, isUnsettled)

    expect(measured.size).toBeGreaterThan(0)
    expect(measured.size).toBeLessThan(20)
    expect(first.backgroundPending).toBe(true)

    const last = renderFramesWhile(controller, inputs, 400, isUnsettled)

    expect(measured.size).toBe(20)
    expect(last.backgroundPending).toBe(false)
  })

  test('a moving view leaves the text unmeasured until it stops', () => {
    const { graph, pageId } = sceneWithCards(3)
    measureReaching(0)
    const renderer = settledRenderer(pageId)
    renderer.navigationPhase = 'pan'
    const controller = stillController()
    const inputs = { renderer, graph }

    const moving = renderFramesWhile(controller, inputs, 5, isUnsettled)

    // The view is moving, so the frame reports no background work to hurry on.
    expect(moving.backgroundPending).toBe(false)
    const hold = expectDefined(controller.readyPageTiles(renderer, graph, pageId), 'ready tiles')
    expect(hold.index.hasUnmeasuredText()).toBe(true)

    renderer.navigationPhase = 'idle'
    renderUntilSettled(controller, inputs)

    const done = expectDefined(controller.readyPageTiles(renderer, graph, pageId), 'ready tiles')
    expect(done.index.hasUnmeasuredText()).toBe(false)
  })
})

describe('page content', () => {
  const resets = { pageSwitched: () => undefined, tooManyStructureChanges: () => undefined }
  const viewport = { minX: 0, minY: 0, maxX: 1280, maxY: 800 }
  const budget = { now: () => 0, remainingMs: 100 }

  function contentOver(graph: SceneGraph, pageId: string, clock: () => number) {
    const content = new TilePageContent(clock, new RenderChunkPictureCache(), new TileImageCache())
    content.sync(graph, pageId, 1, resets)
    return content
  }

  test('ink past a chunk widens it at the next sync without interrupting the quiet spell', () => {
    const { graph, pageId, cards } = sceneWithCards(1)
    measureReaching(180)
    const content = contentOver(graph, pageId, () => 1000)
    const chunk = expectDefined(content.index?.getChunksForNode(cards[0].card.id)[0], 'chunk')
    expect(chunk.maxX).toBe(400)

    expect(content.measureText(graph, viewport, budget)).toBe(true)
    expect(content.hasPendingWork()).toBe(true)
    content.sync(graph, pageId, 2, resets)

    expect(chunk.maxX).toBe(560)
    expect(content.hasPendingWork()).toBe(false)
    expect(content.lastChangeAt).toBe(Number.NEGATIVE_INFINITY)
  })

  test('an edit of the same text does interrupt the quiet spell', () => {
    const { graph, pageId, cards } = sceneWithCards(1)
    measureReaching(0)
    const content = contentOver(graph, pageId, () => 1000)

    content.invalidateNode(cards[0].text.id, graph)
    content.sync(graph, pageId, 2, resets)

    expect(content.lastChangeAt).toBe(1000)
  })
})
