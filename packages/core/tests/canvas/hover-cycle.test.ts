import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { HEAVY_TEST_TIMEOUT_MS } from '@open-pencil/test-support/heavy'

import { expectRgbaPixels } from './helpers'

setDefaultTimeout(HEAVY_TEST_TIMEOUT_MS)

const WIDTH = 480
const HEIGHT = 420

let ck: Awaited<ReturnType<typeof getCanvasKit>>
beforeAll(async () => {
  ck = await getCanvasKit()
}, 60_000)

const black = [
  { type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }
] as const

/** A grey frame with a title and a body text below it, as the scene a page keeps drawing. */
function scene() {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0]).id
  const frame = graph.createNode('FRAME', page, {
    name: 'Container',
    x: 50,
    y: 50,
    width: 300,
    height: 200,
    fills: [
      { type: 'SOLID', color: { r: 0.95, g: 0.95, b: 0.95, a: 1 }, visible: true, opacity: 1 }
    ]
  })
  const text = (name: string, y: number, height: number, content: string, fontSize: number) =>
    graph.createNode('TEXT', page, {
      name,
      x: 50,
      y,
      width: 300,
      height,
      text: content,
      fontSize,
      fontFamily: 'Inter',
      fills: [...black]
    })
  text('Title', 280, 40, 'Hello World', 24)
  text('Body', 330, 60, 'This text must survive hover transitions without disappearing.', 14)
  return { graph, page, frameId: frame.id }
}

async function rendererFor(page: string) {
  const surface = expectDefined(ck.MakeSurface(WIDTH, HEIGHT), 'surface')
  const renderer = new SkiaRenderer(ck, surface)
  await renderer.loadFonts()
  renderer.viewportWidth = WIDTH
  renderer.viewportHeight = HEIGHT
  renderer.dpr = 1
  renderer.zoom = 1
  renderer.pageId = page
  return { renderer, surface }
}

const open: { delete(): void }[] = []
afterAll(() => {
  for (const surface of open) surface.delete()
})

/** The scene and a renderer drawing it, with what the canvas has of it: draws, hovers, and pixels. */
async function drawing() {
  const { graph, page, frameId } = scene()
  const { renderer, surface } = await rendererFor(page)
  open.push(surface)
  let version = 1
  const draw = (hoveredNodeId: string | null = null): Uint8Array => {
    renderer.render(graph, new Set(), hoveredNodeId ? { hoveredNodeId } : {}, version)
    const image = surface.makeImageSnapshot()
    const pixels = image.readPixels(0, 0, {
      width: WIDTH,
      height: HEIGHT,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB
    })
    image.delete()
    return Uint8Array.from(expectRgbaPixels(pixels, 'rendered pixels'))
  }
  const hoverCycle = () => {
    draw(frameId)
    return draw()
  }
  return {
    graph,
    frameId,
    renderer,
    draw,
    hoverCycle,
    edited: () => {
      version += 1
    }
  }
}

function inkedPixels(pixels: Uint8Array): number {
  let inked = 0
  for (let index = 0; index < pixels.length; index += 4)
    if (pixels[index + 3] > 200 && pixels[index] < 80) inked++
  return inked
}

describe('the scene picture across hovering', () => {
  test('the page draws as it did once a layer was hovered and left, text included', async () => {
    const view = await drawing()
    const baseline = view.draw()
    expect(inkedPixels(baseline)).toBeGreaterThan(0)

    expect(view.hoverCycle()).toEqual(baseline)
  })

  test('a stale scene picture is redrawn alike after its fonts were loaded', async () => {
    const view = await drawing()
    view.renderer.invalidateScenePicture()
    view.draw()
    const baseline = view.draw()

    expect(view.hoverCycle()).toEqual(baseline)
  })

  test('the page draws alike through many hover cycles', async () => {
    const view = await drawing()
    const baseline = view.draw()
    for (let cycle = 0; cycle < 10; cycle++) expect(view.hoverCycle()).toEqual(baseline)
  })

  test('an edited scene draws as a fresh renderer draws it, after a hover cycle', async () => {
    const view = await drawing()
    view.draw()
    view.graph.updateNode(view.frameId, { width: 310 })
    view.edited()
    const afterHover = view.hoverCycle()

    const fresh = await drawing()
    fresh.graph.updateNode(fresh.frameId, { width: 310 })
    fresh.edited()
    expect(afterHover).toEqual(fresh.draw())
    expect(inkedPixels(afterHover)).toBeGreaterThan(0)
  })
})
