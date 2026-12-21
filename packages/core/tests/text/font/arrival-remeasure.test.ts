import { afterEach, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'

import { fontManager } from '#core/text/font/manager'
import { fontFaceDemand, fontResolver } from '#core/text/resolver/index'

const FAMILY = 'Late Arriving Test Face'
const PADDING = 32

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

/** Waits for `ready` to hold, which the text's remeasure does after the face's arrival settles. */
async function until(ready: () => boolean, what: string) {
  const deadline = Date.now() + 3000
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`)
    await Bun.sleep(5)
  }
}

test('text measured in a substitute takes its own face’s size once that face arrives', async () => {
  const ck = await getCanvasKit()
  const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(200, 200), 'surface'))
  const editor = createEditor()
  cleanups.push(() => {
    editor.dispose()
    renderer.destroy()
  })
  editor.setCanvasKit(ck, renderer)
  await renderer.loadFonts()

  const text = 'Arriving label'
  // The face is found nowhere, so the text measures in the substitute it draws in.
  fontResolver.exhaust(fontFaceDemand(FAMILY, 'Regular', text))
  const { graph } = editor
  const frame = graph.createNode('FRAME', editor.state.currentPageId, {
    x: 120,
    y: 150,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    paddingLeft: 16,
    paddingRight: 16,
    paddingTop: 12,
    paddingBottom: 12
  })
  const node = graph.createNode('TEXT', frame.id, {
    text: '',
    fontFamily: FAMILY,
    fontSize: 40,
    textAutoResize: 'WIDTH_AND_HEIGHT'
  })
  editor.updateNode(node.id, { text })

  const sizes = () => {
    const textNode = expectDefined(graph.getNode(node.id), 'text')
    return {
      readiness: renderer.nodeFontReadiness(textNode),
      text: textNode.width,
      frame: expectDefined(graph.getNode(frame.id), 'frame').width
    }
  }

  await until(() => sizes().readiness === 'substituted', 'the text to draw in a substitute')
  const substituted = sizes()
  expect(substituted.text).toBeGreaterThan(0)
  expect(substituted.frame).toBe(substituted.text + PADDING)

  // A wider face than the substitute, registered as the family's own, as installing it would.
  const data = expectDefined(
    await fontManager.fetchBundledFont('/Inter-SemiBold.ttf'),
    'bundled Inter SemiBold'
  )
  await fontManager.markLoaded(FAMILY, 'Regular', data)

  await until(() => sizes().readiness === 'ready', 'the face to be ready')
  await until(() => sizes().text > substituted.text, 'the text to be measured in its own face')
  const arrived = sizes()
  expect(arrived.frame).toBe(arrived.text + PADDING)
})
