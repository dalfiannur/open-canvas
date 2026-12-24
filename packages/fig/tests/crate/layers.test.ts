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

test('the scene graph crate places and types layers as the reader does', async () => {
  const turned = (angle: number) => ({
    m00: Math.cos(angle),
    m01: -Math.sin(angle),
    m02: 40,
    m10: Math.sin(angle),
    m11: Math.cos(angle),
    m12: 25
  })
  const plugin = (value: string) => [{ pluginID: 'open-pencil', key: 'nodeType', value }]
  const records = page([
    { guid: guid(10), type: 'FRAME', size: { x: 30, y: 20 }, transform: turned(0.6) },
    { guid: guid(11), type: 'RECTANGLE', size: { x: 30, y: 20 }, transform: turned(-2.4) },
    { guid: guid(12), type: 'LINE', size: { x: 50, y: 0 }, transform: turned(1.1) },
    // Mirrored, and mirrored then turned.
    {
      guid: guid(13),
      type: 'ELLIPSE',
      size: { x: 30, y: 20 },
      transform: { m00: -1, m01: 0, m02: 70, m10: 0, m11: 1, m12: 5 }
    },
    {
      guid: guid(14),
      type: 'ELLIPSE',
      size: { x: 30, y: 20 },
      transform: { m00: -0.8, m01: 0.6, m02: 3, m10: 0.6, m11: 0.8, m12: 9 }
    },
    // Skewed by about 30 degrees, and far past the steepest lean.
    {
      guid: guid(15),
      type: 'RECTANGLE',
      size: { x: 30, y: 20 },
      transform: { m00: 1, m01: 0.5, m02: 0, m10: 0, m11: 0.9, m12: 0 }
    },
    {
      guid: guid(16),
      type: 'RECTANGLE',
      size: { x: 30, y: 20 },
      transform: { m00: 1, m01: 80, m02: 0, m10: 0, m11: 1, m12: 0 }
    },
    // A transform without a finite linear part keeps only its position; no size is 100 wide.
    {
      guid: guid(17),
      type: 'RECTANGLE',
      transform: { m00: Number.NaN, m01: 0, m02: 12, m10: 0, m11: 1, m12: Number.NaN }
    },
    { guid: guid(18), type: 'RECTANGLE', size: { x: Number.NaN, y: 4 } },
    { guid: guid(19), type: 'TEXT_PATH' },
    { guid: guid(20), type: 'SYMBOL' },
    { guid: guid(21), type: 'REGULAR_POLYGON' },
    // Kinds a frame is saved as.
    { guid: guid(22), type: 'FRAME', resizeToFit: true },
    { guid: guid(23), type: 'FRAME', resizeToFit: true, stackMode: 'HORIZONTAL' },
    { guid: guid(24), type: 'FRAME', resizeToFit: true, stackMode: 'NONE' },
    {
      guid: guid(25),
      type: 'FRAME',
      componentPropDefs: [{ id: guid(90), name: 'Size', type: 'VARIANT' }]
    },
    {
      guid: guid(26),
      type: 'FRAME',
      componentPropDefs: [{ id: guid(91), name: 'Label', type: 'TEXT' }]
    },
    { guid: guid(27), type: 'FRAME', pluginData: plugin('COMPONENT_SET') },
    { guid: guid(28), type: 'FRAME', pluginData: plugin('SPEC') },
    { guid: guid(29), type: 'RECTANGLE', pluginData: plugin('SPEC') },
    { guid: guid(30), type: 'RECTANGLE', pluginData: plugin('COMPONENT_SET') },
    {
      guid: guid(31),
      type: 'FRAME',
      pluginData: [
        { pluginID: 'other', key: 'nodeType', value: 'SPEC' },
        { pluginID: 'open-pencil', key: 'nodeType', value: 'SPEC' }
      ]
    },
    { guid: guid(32), type: 'FRAME', name: 'Named', pluginData: plugin('SOMETHING') }
  ] as NodeChange[])
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})
