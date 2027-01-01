import { expect, test } from 'bun:test'

import { FigmaAPI } from '@opencanvas/core/figma-api'
import { OpenCanvasAPI } from '@opencanvas/core/opencanvas-api'
import { compileScript } from '@opencanvas/core/tools'
import { SceneGraph } from '@opencanvas/scene-graph'

test('scripts set layout and text direction through opencanvas, which figma lacks', async () => {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const result = (await compileScript(`
    const frame = figma.createFrame()
    const text = figma.createText()
    const before = opencanvas.getLayoutDirection(frame)
    opencanvas.setLayoutDirection(frame, 'RTL')
    opencanvas.setTextDirection(text, 'RTL')
    return {
      before,
      layout: opencanvas.getLayoutDirection(frame),
      text: opencanvas.getTextDirection(text),
      onFigma: 'layoutDirection' in frame || 'textDirection' in text
    }
  `)(figma)) as { before: string; layout: string; text: string; onFigma: boolean }
  expect(result).toEqual({ before: 'AUTO', layout: 'RTL', text: 'RTL', onFigma: false })
  await expect(
    compileScript(`opencanvas.setTextDirection(figma.createText(), 'UP')`)(figma)
  ).rejects.toThrow('Unknown direction UP; use AUTO, LTR, RTL')
})

test('a layer saved without a layout direction reads AUTO', () => {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const frame = figma.createFrame()
  Reflect.deleteProperty(graph.getNode(frame.id) as object, 'layoutDirection')
  expect(new OpenCanvasAPI(figma).getLayoutDirection(frame)).toBe('AUTO')
})

/** What the Markdown script reads back from the text it wrote. */
interface MarkdownResult {
  text: string
  heading: number
  size: number | 'mixed'
  bold: unknown
}

test('scripts write Markdown into a text through opencanvas, once its fonts are loaded', async () => {
  const figma = new FigmaAPI(new SceneGraph())
  const result = (await compileScript(`
    const text = figma.createText()
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
    await figma.loadFontAsync({ family: 'Inter', style: 'Bold' })
    await opencanvas.setTextMarkdown(text, '# Hi\\n**there** and here')
    return {
      text: text.characters,
      heading: text.getRangeFontSize(0, 1),
      size: text.fontSize === figma.mixed ? 'mixed' : text.fontSize,
      bold: text.getRangeFontName(3, 4)
    }
  `)(figma)) as MarkdownResult
  expect(result).toMatchObject({
    text: 'Hi\nthere and here',
    heading: 30,
    size: 'mixed',
    bold: { family: 'Inter', style: 'Bold' }
  })
  await expect(
    compileScript(`await opencanvas.setTextMarkdown(figma.createText(), 'a \`b\`')`)(figma)
  ).rejects.toThrow('unloaded font "Roboto Mono Medium"')
  await expect(
    compileScript(`await opencanvas.setTextMarkdown(figma.createFrame(), 'a')`)(figma)
  ).rejects.toThrow('Markdown is written into a text layer, not FRAME')
})
