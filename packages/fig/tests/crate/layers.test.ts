import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { layerDifferences } from '#fig-tests/helpers/scene-graph-crate/layers'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

async function expectCrateConvertsAsReader(file: Uint8Array) {
  const { compared, differences } = await layerDifferences(file)
  expect(differences).toEqual([])
  expect(compared).toBeGreaterThan(0)
}

test.each(['gold-preview.fig', 'variable-override-precedence.fig'])(
  'the scene graph crate gives the layers of %s the settings the reader gives them',
  async (fixture) => {
    await expectCrateConvertsAsReader(readFixtureBytes(fixture))
  }
)

const page = (children: NodeChange[]): NodeChange[] => [
  { guid: guid(1), type: 'DOCUMENT' },
  { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: '!' } },
  ...children.map((child, index) => ({
    ...child,
    parentIndex: { guid: guid(2), position: String.fromCharCode(97 + index) }
  }))
]

test('the scene graph crate converts saved settings and defaults as the reader does', async () => {
  const records = page([
    { guid: guid(10), type: 'FRAME', size: { x: 10, y: 10 } },
    {
      guid: guid(11),
      type: 'ROUNDED_RECTANGLE',
      size: { x: 10, y: 10 },
      opacity: 0.5,
      visible: false,
      locked: true,
      blendMode: 'MULTIPLY',
      strokeWeight: 3,
      strokeAlign: 'OUTSIDE',
      cornerRadius: 4,
      rectangleTopLeftCornerRadius: 8,
      rectangleCornerRadiiIndependent: true,
      cornerSmoothing: 0.6,
      horizontalConstraint: 'SCALE',
      verticalConstraint: 'FIXED_MAX',
      minSize: { value: { x: 5, y: 0 } },
      maxSize: { value: { x: 50, y: 0 } },
      targetAspectRatio: { value: { x: 16, y: 9 } },
      mask: true,
      maskType: 'OUTLINE',
      maskIsOutline: true,
      autoRename: false,
      frameMaskDisabled: false
    },
    { guid: guid(12), type: 'STAR', size: { x: 10, y: 10 }, count: 200, starInnerScale: 2 },
    { guid: guid(13), type: 'REGULAR_POLYGON', size: { x: 10, y: 10 }, count: 1 },
    { guid: guid(14), type: 'BOOLEAN_OPERATION', booleanOperation: 'XOR' },
    { guid: guid(15), type: 'BOOLEAN_OPERATION' },
    { guid: guid(16), type: 'FRAME', frameMaskDisabled: false, resizeToFit: true },
    { guid: guid(17), type: 'FRAME', opacity: Number.NaN, strokeWeight: Number.POSITIVE_INFINITY }
  ] as NodeChange[])
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})
