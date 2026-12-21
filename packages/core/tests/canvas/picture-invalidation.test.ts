import { expect, mock, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { EVERY_DETAIL } from '#core/canvas/images/sampling'
import { SamplingSlots } from '#core/canvas/renderer/sampling-slots'
import { invalidateAllPictures, invalidateNodePicture } from '#core/canvas/renderer/state'
import { RenderedBoundsCache } from '#core/canvas/renderer/visual-bounds'
import { TextPreparationCache } from '#core/canvas/text/preparation/cache'

import { asRenderer } from './helpers'

function deletable() {
  return { delete: mock() }
}

function slotsHolding(picture: ReturnType<typeof deletable>) {
  const slots = new SamplingSlots()
  slots.put({ picture, samplingDetail: EVERY_DETAIL })
  return slots
}

test('full picture invalidation resets tiled font-dependent resources', () => {
  const scenePicture = deletable()
  const nodePicture = deletable()
  const textPreparationCache = new TextPreparationCache()
  textPreparationCache.clear = mock()
  const renderer = asRenderer({
    textPreparationCache,
    textFonts: { readiness: new Map() },
    wholeScene: { pictures: slotsHolding(scenePicture), page: null, fontGeneration: 1 },
    nodePictures: new Map([['node', slotsHolding(nodePicture)]]),
    tiledScene: { invalidateStructure: mock() },
    renderedBounds: { forgetTexts: mock() }
  })

  invalidateAllPictures(renderer)

  expect(textPreparationCache.clear).toHaveBeenCalledTimes(1)
  expect(renderer.tiledScene.invalidateStructure).toHaveBeenCalledTimes(1)
  expect(scenePicture.delete).toHaveBeenCalledTimes(1)
  expect(nodePicture.delete).toHaveBeenCalledTimes(1)
  expect(renderer.renderedBounds.forgetTexts).toHaveBeenCalledTimes(1)
})

test('full picture invalidation keeps the bounds of layers that hold no text', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', page, { width: 10, height: 10, clipsContent: false })
  const plain = graph.createNode('FRAME', frame.id, { y: 20, width: 10, height: 10 })
  const label = graph.createNode('TEXT', frame.id, {
    y: 40,
    width: 30,
    height: 10,
    text: 'Hi',
    derivedTextHeight: 10
  })
  const renderedBounds = new RenderedBoundsCache()
  const renderer = asRenderer({
    textPreparationCache: new TextPreparationCache(),
    textFonts: { readiness: new Map() },
    wholeScene: { pictures: new SamplingSlots(), page: null, fontGeneration: 1 },
    nodePictures: new Map(),
    tiledScene: { invalidateStructure: mock() },
    renderedBounds
  })
  renderedBounds.ownAxes(graph, frame)
  const kept = renderedBounds.ownAxes(graph, plain)
  // As a text whose fonts are ready again would measure, without the graph hearing of a change.
  label.derivedTextHeight = 154

  invalidateAllPictures(renderer)

  expect(renderedBounds.ownAxes(graph, plain)).toBe(kept)
  expect(renderedBounds.ownAxes(graph, label).maxY).toBe(154)
  expect(renderedBounds.ownAxes(graph, frame).maxY).toBe(194)
})

test('node picture invalidation removes the changed node picture and keeps its parent', () => {
  const parentPicture = deletable()
  const childPicture = deletable()
  const textPreparationCache = new TextPreparationCache()
  textPreparationCache.deleteNode = mock()
  const renderer = asRenderer({
    textPreparationCache,
    textFonts: { readiness: new Map() },
    nodePictures: new Map([
      ['parent', slotsHolding(parentPicture)],
      ['child', slotsHolding(childPicture)]
    ]),
    renderedBounds: { forget: mock() },
    layoutGrids: { forget: mock() }
  })

  invalidateNodePicture(renderer, 'child')

  expect(textPreparationCache.deleteNode).toHaveBeenCalledWith('child', {
    keepShaping: false
  })
  expect(parentPicture.delete).not.toHaveBeenCalled()
  expect(childPicture.delete).toHaveBeenCalledTimes(1)
  expect([...renderer.nodePictures.keys()]).toEqual(['parent'])
  expect(renderer.renderedBounds.forget).toHaveBeenCalledWith('child')
  expect(renderer.layoutGrids.forget).toHaveBeenCalledWith('child')

  invalidateNodePicture(renderer, 'child', ['width', 'height', 'x'])
  expect(textPreparationCache.deleteNode).toHaveBeenLastCalledWith('child', {
    keepShaping: true
  })
  invalidateNodePicture(renderer, 'child', ['width', 'text'])
  expect(textPreparationCache.deleteNode).toHaveBeenLastCalledWith('child', {
    keepShaping: false
  })
})
