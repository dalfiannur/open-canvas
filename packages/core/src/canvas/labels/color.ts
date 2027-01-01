import { compositeOver, readableForeground } from '@opencanvas/scene-graph/color'
import { WHITE } from '@opencanvas/scene-graph/constants'
import type { Color } from '@opencanvas/scene-graph/primitives'

export function canvasLabelForeground(background: Color, canvasBackground: Color = WHITE): Color {
  return readableForeground(compositeOver(background, canvasBackground))
}
