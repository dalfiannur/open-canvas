import { afterEach, expect, test, vi } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { fontManager } from '@open-pencil/core/text'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { FONT_FIXTURES } from '@open-pencil/test-support/fonts/files'

const cjkFallbackFamilies = fontManager.getCJKFallbackFamilies()
const originalFamilies = [...cjkFallbackFamilies]
let renderer: SkiaRenderer | undefined

afterEach(() => {
  cjkFallbackFamilies.length = 0
  for (const family of originalFamilies) cjkFallbackFamilies.push(family)
  vi.restoreAllMocks()
  renderer?.destroy()
  renderer = undefined
})

test('CJK text waits for fallback fonts and repaints once they load', async () => {
  const ck = await getCanvasKit()
  renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(200, 200), 'surface'))
  const fallbackData = await readFile(FONT_FIXTURES.cjk)
  cjkFallbackFamilies.length = 0

  let releaseFallback: () => void = () => undefined
  const fallbackGate = new Promise<void>((resolve) => {
    releaseFallback = resolve
  })
  vi.spyOn(fontManager, 'ensureFallbackPack').mockImplementation(async (scripts = ['cjk']) => {
    await fallbackGate
    await fontManager.markLoaded('Noto Sans CJK SC', 'Regular', fallbackData.buffer)
    fontManager.setCJKFallbackFamily('Noto Sans CJK SC')
    return Object.fromEntries(scripts.map((script) => [script, ['Noto Sans CJK SC']]))
  })

  const graph = new SceneGraph()
  const text = graph.createNode('TEXT', graph.getPages()[0].id, {
    name: 'CJK Regression',
    width: 300,
    height: 60,
    text: '你好世界App',
    textLanguage: 'zh-Hans',
    fontSize: 32,
    fontFamily: 'Inter'
  })

  let repaints = 0
  await renderer.loadFonts(() => {
    repaints += 1
  })
  expect(renderer.isNodeFontLoaded(text)).toBe(false)
  expect(repaints).toBe(0)

  releaseFallback()
  await fallbackGate
  await Bun.sleep(0)

  expect(renderer.nodeFontReadiness(text)).toBe('ready')
  expect(renderer.isNodeFontLoaded(text)).toBe(true)
  expect(repaints).toBe(1)
})
