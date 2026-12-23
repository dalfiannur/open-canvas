import type { Page } from '@playwright/test'

import type { ShapeWithTextType } from '@open-pencil/scene-graph/shape-with-text'

type RGB = readonly [number, number, number]

export interface ShapeWithTextSetup {
  kind: ShapeWithTextType
  label: string
  x: number
  y: number
  width: number
  height: number
  fill: RGB
  /** The line colour; null leaves the shape without a stroke. */
  stroke: RGB | null
  /** The label's own colour, kept on the label layer as FigJam keeps it. */
  labelColor: RGB
  /** Where the stroke sits on the outline; centred unless set. */
  strokeAlign?: 'INSIDE' | 'CENTER' | 'OUTSIDE'
  strokeWeight?: number
}

/** Places shapes with text as the editor draws them, each with its label laid out inside. */
export function shapeWithTextDriver(page: () => Page) {
  return {
    place(shapes: readonly ShapeWithTextSetup[]) {
      return page().evaluate((setups) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        const solid = ([r, g, b]: readonly [number, number, number]) => ({
          type: 'SOLID' as const,
          color: { r, g, b, a: 1 },
          visible: true,
          opacity: 1
        })
        for (const shape of setups) {
          const id = store.createShape(
            'SHAPE_WITH_TEXT',
            shape.x,
            shape.y,
            shape.width,
            shape.height
          )
          store.graph.updateNode(id, {
            name: shape.label,
            shapeWithTextType: shape.kind,
            fills: [solid(shape.fill)],
            strokes: shape.stroke
              ? [
                  {
                    ...solid(shape.stroke),
                    weight: shape.strokeWeight ?? 2,
                    align: shape.strokeAlign ?? 'CENTER'
                  }
                ]
              : []
          })
          const [label] = store.graph.getChildren(id)
          store.graph.updateNode(label.id, { text: shape.label, fills: [solid(shape.labelColor)] })
          store.runLayoutForNode(id)
        }
        store.clearSelection()
        store.requestRender()
      }, shapes)
    }
  }
}
