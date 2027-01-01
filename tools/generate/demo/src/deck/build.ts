import { createDocumentGraph } from '@opencanvas/core'
import { exportFigFile } from '@opencanvas/core/io/formats/fig'
import { computeAllLayouts } from '@opencanvas/core/layout'
import { prepareGraphFonts } from '@opencanvas/core/text'

import { withMeasuredText, withMeasuringRenderer } from '../build'
import { createDeck } from './slides'

/** The deck as `.deck` bytes, as the docs landing opens it. */
export async function buildDemoDeck(): Promise<Uint8Array> {
  return withMeasuringRenderer((renderer) =>
    withMeasuredText(renderer, async () => {
      // A deck as the app makes one.
      const graph = createDocumentGraph('slides', 'light')
      const [page] = graph.getPages()
      await createDeck(graph, page.id)
      await prepareGraphFonts(graph, [page.id])
      computeAllLayouts(graph, page.id)
      return exportFigFile(graph, { ck: renderer.ck, renderer })
    })
  )
}
