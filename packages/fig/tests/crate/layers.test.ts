import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { layerDifferences } from '#fig-tests/helpers/scene-graph-crate/layers'
import {
  lineNetwork,
  triangleNetwork,
  vectorNetwork,
  vectorSegment,
  vectorVertex
} from '#fig-tests/helpers/vector-network'

import { buildStyleOverrideTable, encodeVectorNetworkBlob } from '@open-pencil/fig/node-change'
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

test('the scene graph crate converts paints, effects, and stroke settings as the reader does', async () => {
  const color = (r: number, g = 0, b = 0, a = 1) => ({ r, g, b, a })
  const stops = [
    { color: color(1), position: 0 },
    { color: color(0, 0, 1, 0.5), position: 1 }
  ]
  const transform = { m00: 1, m01: 0.25, m02: 0.5, m10: -0.25, m11: 1, m12: 0.125 }
  const assignments = [{ defID: guid(90), value: { boolValue: true } }]
  const records = page([
    {
      guid: guid(10),
      type: 'RECTANGLE',
      size: { x: 10, y: 10 },
      fillPaints: [
        { type: 'SOLID', color: color(0.2, 0.4, 0.6, 0.8), opacity: 0.5, blendMode: 'MULTIPLY' },
        { type: 'SOLID', visible: false },
        { type: 'GRADIENT_LINEAR', stops, transform, opacity: 0.75 },
        { type: 'GRADIENT_RADIAL', transform },
        { type: 'SOLID', stops, transform },
        {
          type: 'IMAGE',
          image: { hash: new Uint8Array([0, 15, 255, 16]) },
          imageScaleMode: 'STRETCH',
          transform,
          rotation: 90,
          paintFilter: { exposure: 0.2, contrast: 0.3, vibrance: -0.1, tint: 0, shadows: 0.5 }
        },
        {
          type: 'IMAGE',
          image: { hash: new Uint8Array([1, 2, 3]) },
          imageScaleMode: 'TILE',
          transform,
          scale: 0.5,
          paintFilter: { exposure: 0, tint: 0 }
        },
        { type: 'IMAGE', image: { hash: new Uint8Array([]) } },
        { type: 'IMAGE', imageScaleMode: 'FIT', rotation: 0 },
        {
          type: 'VIDEO',
          image: { hash: new Uint8Array([9]) },
          video: { hash: new Uint8Array([10, 11]) }
        },
        {
          type: 'PATTERN',
          sourceNodeId: guid(12),
          spacing: 3,
          patternSpacing: { x: 1, y: 2 },
          patternTileType: 'HORIZONTAL_HEXAGONAL',
          verticalAlignment: 'END',
          horizontalAlignment: 'CENTER'
        },
        {
          type: 'NOISE',
          noiseType: 'DUOTONE',
          density: 0,
          noiseSize: { x: 2, y: 3 }
        },
        {
          type: 'CUSTOM',
          customEffectId: { guid: guid(77) },
          componentPropAssignments: assignments
        },
        {
          type: 'CUSTOM',
          customEffectId: { assetRef: { key: 'asset', version: '3' } },
          componentPropAssignments: []
        }
      ]
    },
    {
      guid: guid(11),
      type: 'ELLIPSE',
      size: { x: 10, y: 10 },
      effects: [
        {
          type: 'DROP_SHADOW',
          color: color(0, 0, 0, 0.25),
          offset: { x: 2, y: 4 },
          radius: 8,
          spread: 1,
          blendMode: 'MULTIPLY',
          showShadowBehindNode: false
        },
        { type: 'INNER_SHADOW', visible: false },
        { type: 'REPEAT', count: 3 },
        { type: 'FOREGROUND_BLUR', radius: 6 },
        {
          type: 'BACKGROUND_BLUR',
          radius: 10,
          blurOpType: 'PROGRESSIVE',
          startRadius: 2,
          endOffset: { x: 0.25, y: 0.75 }
        },
        { type: 'DROP_SHADOW', blurOpType: 'PROGRESSIVE', radius: 1 },
        {
          type: 'GLASS',
          refractionIntensity: 0.4,
          refractionRadius: 12,
          specularAngle: -30,
          chromaticAberration: 0.2
        },
        { type: 'GLASS' },
        { type: 'NOISE', noiseType: 'DUOTONE', color: color(0.5, 0.5, 0.5), density: 0.5, seed: 7 },
        {
          type: 'NOISE',
          noiseType: 'DUOTONE',
          color: color(1),
          secondaryColor: color(0, 1),
          noiseSize: { x: 0.25, y: 0.5 }
        },
        { type: 'NOISE', noiseType: 'MULTITONE', opacity: 3, density: 5 },
        { type: 'NOISE', noiseSize: { x: 500, y: -4 } },
        { type: 'GRAIN', seed: 4, noiseSize: { x: 3, y: 2 }, clipToShape: false },
        { type: 'GRAIN' },
        {
          type: 'CUSTOM',
          customEffectId: { guid: guid(78) },
          componentPropAssignments: assignments
        },
        { type: 'CUSTOM', customEffectId: { assetRef: { key: 'effect' } } }
      ]
    },
    {
      guid: guid(13),
      type: 'LINE',
      size: { x: 40, y: 0 },
      strokeCap: 'ROUND',
      dashPattern: [4, 2],
      borderTopWeight: 1,
      borderRightWeight: 2,
      borderBottomWeight: 3,
      borderLeftWeight: Number.NaN,
      borderStrokeWeightsIndependent: true,
      miterLimit: 7
    },
    { guid: guid(14), type: 'LINE', size: { x: 40, y: 0 }, miterLimit: Number.NaN }
  ] as NodeChange[])
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate reads vector networks, geometry, and strokes as the reader does', async () => {
  // A triangle whose corners are styled, and whose one region has paints of its own.
  const styled = triangleNetwork()
  Object.assign(styled.vertices[0], { strokeJoin: 'ROUND', cornerRadius: 4, strokeCap: 'SQUARE' })
  styled.vertices[1].handleMirroring = 'ANGLE_AND_LENGTH'
  styled.regions[0].fills = [
    { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
  ] as never
  styled.regions[0].fillStyleId = '1:5'
  const { table, styleToId, regionStyleIds } = buildStyleOverrideTable(styled, (id) => ({
    guid: guid(Number(id.split(':')[1]))
  }))
  const triangle = encodeVectorNetworkBlob(styled, styleToId, regionStyleIds)
  const evenOdd = vectorNetwork(
    [vectorVertex(0, 0), vectorVertex(10, 0), vectorVertex(5, 8)],
    [vectorSegment(0, 1), vectorSegment(1, 2), vectorSegment(2, 0)],
    [
      { windingRule: 'EVENODD', loops: [[0, 1, 2]] },
      { windingRule: 'EVENODD', loops: [[2, 1, 0]] }
    ]
  )
  const blobs = [
    triangle, // 0
    encodeVectorNetworkBlob(lineNetwork()), // 1
    triangle.slice(0, 30), // 2: cut short
    new Uint8Array([1, 2, 3, 255]), // 3
    new Uint8Array(), // 4
    encodeVectorNetworkBlob(evenOdd) // 5
  ]
  const vector = (id: number, fields: Record<string, unknown>) => ({
    guid: guid(id),
    type: 'VECTOR',
    size: { x: 200, y: 100 },
    ...fields
  })
  const vectorData = (blob: number, extra: Record<string, unknown> = {}) => ({
    vectorNetworkBlob: blob,
    normalizedSize: { x: 100, y: 100 },
    styleOverrideTable: table,
    ...extra
  })
  const paint = { type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 } }
  const records = page([
    vector(10, {
      vectorData: vectorData(0),
      strokePaints: [paint, { ...paint, opacity: 0.5 }],
      strokeWeight: 2,
      strokeAlign: 'INSIDE',
      strokeCap: 'ROUND',
      dashPattern: [4, 2],
      fillGeometry: [{ windingRule: 'ODD', commandsBlob: 3 }],
      strokeGeometry: [
        { windingRule: 'NONZERO', commandsBlob: 3 },
        { windingRule: 'ODD', commandsBlob: 4 },
        { commandsBlob: 99 },
        { windingRule: 'ODD' },
        { windingRule: 'ODD', commandsBlob: 3 }
      ]
    }),
    // Its own join wins over the vertices'.
    vector(11, { vectorData: vectorData(0), strokeJoin: 'BEVEL', strokePaints: [paint] }),
    // A blob that is cut short, and one that is not there, give no network.
    vector(12, { vectorData: vectorData(2), strokePaints: [paint] }),
    vector(13, { vectorData: vectorData(50) }),
    vector(14, { vectorData: { normalizedSize: { x: 1, y: 1 } } }),
    // No saved size scales nothing, and a flat one scales one axis.
    vector(15, { vectorData: { vectorNetworkBlob: 1 } }),
    vector(16, {
      size: { x: 80, y: 0 },
      vectorData: { vectorNetworkBlob: 1, normalizedSize: { x: 40, y: 0 } }
    }),
    vector(17, { vectorData: { vectorNetworkBlob: 1, normalizedSize: { x: 0, y: -1 } } }),
    // One path lines up with regions that share a winding rule; two paths with none.
    vector(18, {
      vectorData: { vectorNetworkBlob: 5 },
      fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: 3 }]
    }),
    vector(19, {
      vectorData: { vectorNetworkBlob: 5 },
      fillGeometry: [
        { windingRule: 'NONZERO', commandsBlob: 3 },
        { windingRule: 'ODD', commandsBlob: 3 }
      ]
    }),
    vector(20, {
      vectorData: { vectorNetworkBlob: 1 },
      fillGeometry: [
        { windingRule: 'NONZERO', commandsBlob: 3 },
        { windingRule: 'ODD', commandsBlob: 3 },
        { windingRule: 'ODD', commandsBlob: 3 }
      ]
    }),
    { guid: guid(21), type: 'ELLIPSE', arcData: { startingAngle: 1 } },
    { guid: guid(22), type: 'ELLIPSE', arcData: {} },
    { guid: guid(23), type: 'ELLIPSE', arcData: { endingAngle: 3, innerRadius: 0.5 } },
    { guid: guid(24), type: 'ELLIPSE', strokePaints: [paint], strokeWeight: Number.NaN }
  ] as NodeChange[])
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records, blobs)))
})

test('the scene graph crate converts auto layout and shared styles as the reader does', async () => {
  const style = (id: number) => ({ guid: guid(id) })
  const records = page([
    {
      guid: guid(10),
      type: 'FRAME',
      stackMode: 'HORIZONTAL',
      stackSpacing: 8,
      stackPadding: 4,
      stackVerticalPadding: 6,
      stackPaddingRight: 12,
      stackPrimarySizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
      stackCounterSizing: 'RESIZE_TO_FIT',
      stackPrimaryAlignItems: 'SPACE_EVENLY',
      stackCounterAlignItems: 'BASELINE',
      stackWrap: 'WRAP',
      stackCounterSpacing: Number.NaN,
      stackCounterAlignContent: 'SPACE_BETWEEN',
      stackReverseZIndex: true,
      bordersTakeSpace: true,
      stackLayoutVersion: 1
    },
    // An older frame follows the older rule; a vertical one saved without its sizing hugs.
    { guid: guid(11), type: 'FRAME', stackMode: 'VERTICAL', stackCounterSpacing: 5 },
    { guid: guid(12), type: 'FRAME', stackMode: 'GRID', stackPrimaryAlignItems: 'MAX' },
    {
      guid: guid(13),
      type: 'FRAME',
      stackMode: 'VERTICAL',
      stackPrimarySizing: 'FIXED',
      stackJustify: 'CENTER',
      stackCounterAlign: 'STRETCH',
      stackSpacing: Number.POSITIVE_INFINITY,
      stackCounterSpacing: Number.NEGATIVE_INFINITY,
      stackLayoutVersion: 0
    },
    // What a child asks of its stack.
    {
      guid: guid(14),
      type: 'RECTANGLE',
      stackPositioning: 'ABSOLUTE',
      stackChildPrimaryGrow: 1,
      stackChildAlignSelf: 'STRETCH'
    },
    {
      guid: guid(15),
      type: 'RECTANGLE',
      stackChildAlignSelf: 'BASELINE',
      stackPositioning: 'AUTO'
    },
    {
      guid: guid(16),
      type: 'RECTANGLE',
      styleIdForFill: style(40),
      styleIdForStrokeFill: style(41),
      styleIdForText: style(42),
      styleIdForEffect: style(43),
      styleIdForGrid: { guid: { sessionID: 4294967295, localID: 4294967295 } },
      ancestorPathBeforeDeletion: [guid(1), guid(2)],
      internalOnly: true
    },
    { guid: guid(17), type: 'RECTANGLE', styleIdForFill: {}, styleType: 'NONE' },
    { guid: guid(18), type: 'RECTANGLE', styleType: 'FILL' },
    { guid: guid(19), type: 'RECTANGLE', styleType: 'TEXT' },
    { guid: guid(20), type: 'RECTANGLE', styleType: 'EFFECT' },
    { guid: guid(21), type: 'RECTANGLE', styleType: 'GRID' },
    { guid: guid(22), type: 'RECTANGLE', styleType: 'STROKE' }
  ] as NodeChange[])
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate gives layers the component settings the reader gives them', async () => {
  const def = (id: number, name: string, type: string, extra: object = {}) => ({
    id: guid(id),
    name,
    type,
    ...extra
  })
  const records = page([
    {
      guid: guid(10),
      type: 'SYMBOL',
      name: 'Button',
      componentPropDefs: [
        def(50, 'Size', 'VARIANT', {
          preferredValues: { stringValues: ['S', 'L'] },
          description: 'How big'
        }),
        def(51, 'State', 'VARIANT'),
        def(52, 'Label', 'TEXT', { initialValue: { textValue: { characters: 'Hi' } } }),
        def(53, 'Shown', 'BOOL', { initialValue: { boolValue: false } }),
        def(54, 'Icon', 'INSTANCE_SWAP', {
          initialValue: { guidValue: guid(9) },
          preferredValues: { instanceSwapValues: [{ key: 'a' }, {}, { key: 'b' }] }
        }),
        def(55, 'Body', 'SLOT', {
          slotPropConfig: { displayByDefault: true, minChildren: 1 },
          preferredValues: { instanceSwapValues: [] }
        }),
        def(56, 'Tint', 'COLOR'),
        { id: guid(57), type: 'TEXT' },
        { name: 'Anonymous', type: 'TEXT' }
      ],
      stateGroupPropertyValueOrders: [
        { property: 'Other', values: ['x'] },
        { property: 'State', values: ['Rest', 'Hover'] }
      ],
      componentPropRefs: [
        { defID: guid(52), componentPropNodeField: 'TEXT_DATA' },
        { defID: guid(53), componentPropNodeField: 'VISIBLE' },
        { defID: guid(54), componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' },
        { defID: guid(55), componentPropNodeField: 'SLOT_CONTENT_ID' },
        { defID: guid(55), componentPropNodeField: 'VISIBLE', isDeleted: true },
        { defID: guid(55), componentPropNodeField: 'INHERIT_FILL_STYLE_ID' },
        { componentPropNodeField: 'VISIBLE' }
      ],
      componentKey: 'abc',
      sourceLibraryKey: 'lib',
      publishID: guid(8),
      overrideKey: { sessionID: 4294967295, localID: 4294967295 },
      sharedSymbolVersion: '1',
      publishedVersion: '2',
      isPublishable: true,
      isSymbolPublishable: true,
      symbolDescription: 'A button',
      symbolLinks: [{ uri: 'https://example.com', displayName: 'Docs' }, { displayText: 'none' }],
      variantPropSpecs: [
        { propDefId: guid(50), value: 'L' },
        { propDefId: guid(99), value: 'Z' },
        { propDefId: guid(51) },
        { value: 'lost' }
      ]
    },
    {
      guid: guid(11),
      type: 'INSTANCE',
      symbolData: { symbolID: guid(10) },
      propsAreBubbled: true,
      componentPropDefs: [def(60, 'Ignored', 'TEXT')],
      componentPropAssignments: [
        { defID: guid(52), value: { textValue: { characters: 'Go' } } },
        { defID: guid(53), value: { boolValue: true } },
        { defID: guid(54), value: { guidValue: guid(12) } },
        { defID: guid(55), varValue: { value: { symbolIdValue: { guid: guid(13) } } } },
        { defID: guid(56), varValue: { value: { boolValue: false } } },
        { defID: guid(57), varValue: { value: { textValue: 'plain' } } },
        { defID: guid(58), varValue: { value: { textDataValue: { characters: 'rich' } } } },
        { defID: guid(59), value: {} },
        { value: { boolValue: true } }
      ]
    },
    // Without definitions a variant's values come from its name.
    { guid: guid(12), type: 'SYMBOL', name: ' Size = Large ,State=Hover, loose,=x,A=b=c' },
    { guid: guid(13), type: 'SYMBOL', name: 'Size=L', variantPropSpecs: [{ propDefId: guid(1) }] },
    { guid: guid(14), type: 'RECTANGLE', name: 'a=b' }
  ] as NodeChange[])
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate converts layout grids and guides as the reader does', async () => {
  const records = page([
    {
      guid: guid(10),
      type: 'FRAME',
      layoutGrids: [
        {
          type: 'STRETCH',
          axis: 'X',
          pattern: 'STRIPES',
          numSections: 4,
          gutterSize: 16,
          offset: 8
        },
        {
          type: 'MIN',
          axis: 'Y',
          visible: false,
          sectionSize: 20,
          color: { r: 1, g: 0, b: 0.5, a: 0.1 }
        },
        // Without an alignment a grid is dropped.
        { axis: 'X', numSections: 2 }
      ],
      guides: [
        { axis: 'X', offset: 12, guid: guid(30) },
        { axis: 'Y', offset: Number.NaN },
        { axis: 'Y', offset: -4.5 },
        { offset: 3 },
        { axis: 'X', offset: Number.POSITIVE_INFINITY, guid: guid(31) }
      ]
    },
    { guid: guid(11), type: 'FRAME', layoutGrids: [], guides: [] },
    { guid: guid(12), type: 'FRAME' }
  ] as NodeChange[])
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate reads what records keep beside their drawing as the reader does', async () => {
  const mine = (key: string, value: unknown) => ({
    pluginID: 'open-pencil',
    key,
    value: typeof value === 'string' ? value : JSON.stringify(value)
  })
  const modes = (...entries: [number, number][]) => ({
    entries: entries.map(([set, mode]) => ({
      variableSetID: { guid: guid(set) },
      variableModeID: guid(mode)
    }))
  })
  const records = page([
    {
      guid: guid(10),
      type: 'FRAME',
      variableModeBySetMap: {
        entries: [
          ...modes([40, 41], [42, 43], [40, 44]).entries,
          { variableSetID: { guid: guid(45) } },
          { variableModeID: guid(46) }
        ]
      },
      pluginData: [
        { pluginID: 'figma-plugin', key: 'note', value: 'hello' },
        { pluginID: 'open-pencil', key: 'nodeType' },
        { key: 'orphan', value: 'x' }
      ],
      pluginRelaunchData: [
        { pluginID: 'p', command: 'open', message: 'Open', isDeleted: false },
        { pluginID: 'q', command: 'gone', isDeleted: true },
        {}
      ]
    },
    {
      guid: guid(11),
      type: 'FRAME',
      pluginData: [
        mine('librarySource', {
          identity: { libraryId: 'l', assetKey: 'a', revisionId: 'r', extra: 1 },
          sourceNodeId: 'n',
          readOnly: true,
          contentHash: 'h'
        }),
        mine('libraryLayer', 'layer-1')
      ]
    },
    {
      guid: guid(12),
      type: 'FRAME',
      pluginData: [
        mine('librarySource', { identity: { libraryId: 'l', assetKey: 'a' } }),
        mine('libraryLayer', '')
      ]
    },
    {
      guid: guid(13),
      type: 'FRAME',
      pluginData: [
        mine('librarySource', {
          identity: { libraryId: 'l', assetKey: 'a', revisionId: 'r' },
          readOnly: 'yes'
        }),
        mine('libraryLayer', 'x'.repeat(1025))
      ]
    },
    {
      guid: guid(14),
      type: 'FRAME',
      pluginData: [{ pluginID: 'open-pencil', key: 'librarySource', value: '{' }]
    },
    // A status stays while Figma's field agrees with it, and gives way to Figma's once it does not.
    { guid: guid(15), type: 'SECTION', pluginData: [mine('status', 'draft')] },
    {
      guid: guid(16),
      type: 'SECTION',
      pluginData: [mine('status', 'draft')],
      sectionStatusInfo: { status: 'BUILD' }
    },
    {
      guid: guid(17),
      type: 'SECTION',
      pluginData: [mine('status', 'ready-for-dev')],
      sectionStatusInfo: { status: 'BUILD' }
    },
    {
      guid: guid(18),
      type: 'SECTION',
      pluginData: [mine('status', 'ready-for-dev')],
      sectionStatusInfo: { status: 'COMPLETED' }
    },
    { guid: guid(19), type: 'SECTION', pluginData: [mine('status', 'completed')] },
    { guid: guid(20), type: 'SECTION', sectionStatusInfo: { status: 'COMPLETED' } },
    { guid: guid(21), type: 'SECTION', sectionStatusInfo: { status: 'NONE' } },
    { guid: guid(22), type: 'SECTION', pluginData: [mine('status', '')] },
    {
      guid: guid(23),
      type: 'FRAME',
      exportSettings: [
        { imageType: 'PNG', constraint: { type: 'CONTENT_SCALE', value: 2 } },
        { imageType: 'PNG', constraint: { type: 'CONTENT_SCALE', value: 5000 } },
        { imageType: 'PNG', constraint: { type: 'CONTENT_SCALE', value: 0 } },
        { imageType: 'JPEG', suffix: '@w', constraint: { type: 'CONTENT_WIDTH', value: 320 } },
        {
          imageType: 'SVG',
          constraint: { type: 'CONTENT_HEIGHT', value: 90 },
          contentsOnly: false
        },
        { imageType: 'SVG', svgOutlineText: false, svgIDMode: 'ALWAYS', svgForceStrokeMasks: true },
        {
          imageType: 'SVG',
          svgOutlineText: true,
          svgIDMode: 'IF_NEEDED',
          svgForceStrokeMasks: false
        },
        { imageType: 'PDF', useAbsoluteBounds: true, colorProfile: 'DISPLAY_P3_V4' },
        { imageType: 'PDF', colorProfile: 'SRGB', suffix: '' },
        { imageType: 'PDF', colorProfile: 'CMYK' },
        { imageType: 'LOTTIE' },
        { imageType: 'DOTLOTTIE' },
        { imageType: 'MP4' },
        { imageType: 'GIF', constraint: { type: 'CONTENT_SCALE', value: 3 } },
        { imageType: 'PNG', constraint: { type: 'CONTENT_SCALE', value: Number.NaN } },
        { constraint: { type: 'CONTENT_SCALE', value: 1 } }
      ]
    },
    // What Open Canvas saved counts when every entry is valid, and otherwise Figma's own do.
    {
      guid: guid(24),
      type: 'FRAME',
      exportSettings: [{ imageType: 'PNG' }],
      pluginData: [
        mine('exportSettings', [
          { scale: 2, format: 'webp', suffix: '', contentsOnly: true, ignored: 1 },
          {
            scale: 5000,
            format: 'png',
            size: { type: 'WIDTH', value: 100 },
            colorProfile: 'DOCUMENT'
          },
          { scale: 0.001, format: 'design-md', svgIdAttribute: false, svgSimplifyStroke: true }
        ])
      ]
    },
    {
      guid: guid(25),
      type: 'FRAME',
      exportSettings: [{ imageType: 'PNG' }],
      pluginData: [
        mine('exportSettings', [
          { scale: 2, format: 'webp' },
          { scale: 1, format: 'gif' }
        ])
      ]
    },
    {
      guid: guid(26),
      type: 'FRAME',
      exportSettings: [{ imageType: 'PNG' }],
      pluginData: [mine('exportSettings', [{ scale: 1, format: 'png', colorProfile: 'CMYK' }])]
    },
    {
      guid: guid(27),
      type: 'FRAME',
      exportSettings: [{ imageType: 'PNG' }],
      pluginData: [mine('exportSettings', [])]
    },
    {
      guid: guid(28),
      type: 'FRAME',
      exportSettings: [{ imageType: 'PNG' }],
      pluginData: [
        mine('exportSettings', [{ scale: 1, format: 'png', size: { type: 'DEPTH', value: 1 } }])
      ]
    },
    {
      guid: guid(29),
      type: 'FRAME',
      exportSettings: [{ imageType: 'PNG' }],
      pluginData: [mine('exportSettings', [{ scale: 1, format: 'png', contentsOnly: null }])]
    }
  ] as NodeChange[])
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate reads text settings and faces as the reader does', async () => {
  const text = (characters: string, fields: Record<string, unknown> = {}) => ({
    type: 'TEXT',
    size: { x: 100, y: 20 },
    textData: { characters },
    ...fields
  })
  const meta = (family: string, style: string, fontWeight: number, fontStyle: string) => ({
    key: { family, style, postscript: '' },
    fontWeight,
    fontStyle
  })
  const baseline = (fields: Record<string, unknown>) => ({
    position: { x: 0, y: 14 },
    width: 50,
    lineHeight: 20,
    lineAscent: 14,
    firstCharacter: 0,
    endCharacter: 3,
    ...fields
  })
  const records = page(
    [
      text('plain'),
      text('styled', {
        fontSize: 18,
        fontName: { family: 'Roboto', style: 'Bold Italic', postscript: '' },
        textAlignHorizontal: 'CENTER',
        textAlignVertical: 'BOTTOM',
        textAutoResize: 'HEIGHT',
        textCase: 'UPPER',
        textDecoration: 'UNDERLINE',
        textDecorationStyle: 'WAVY',
        textDecorationThickness: { value: 2, units: 'PIXELS' },
        textDecorationFillPaints: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } }],
        textDecorationSkipInk: false,
        textUnderlineOffset: { value: 3, units: 'PIXELS' },
        leadingTrim: 'CAP_HEIGHT',
        lineHeight: { value: 24, units: 'PIXELS' },
        letterSpacing: { value: 5, units: 'PERCENT' },
        maxLines: 3,
        listSpacing: 4,
        paragraphSpacing: 8,
        paragraphIndent: 12,
        hangingList: true,
        detachOpticalSizeFromFontSize: true,
        textTruncation: 'ENDING'
      }),
      // A face's names, read for the weight and slant they spell.
      ...[
        'Thin',
        'Extra Light Italic',
        'Book',
        'Semi Bold',
        'Black Oblique',
        'Condensed Bold',
        'Retina 450',
        'Weight 600 Italic',
        'Heavy Extended',
        'Unheard Of',
        ''
      ].map((style) => text(style, { fontName: { family: 'Face', style, postscript: '' } })),
      // A face the file's glyphs measured wins over its name.
      text('measured', {
        fontName: { family: 'Avenir', style: 'Book', postscript: '' },
        derivedTextData: {
          fontMetaData: [
            meta('Other', 'Book', 700, 'ITALIC'),
            meta('Avenir', 'Book', 350, 'NORMAL')
          ]
        }
      }),
      text('measured italic', {
        fontName: { family: 'Avenir', style: 'Book', postscript: '' },
        derivedTextData: { fontMetaData: [meta('Avenir', 'Book', 450, 'ITALIC')] }
      }),
      // Line heights, in each unit and as Figma writes automatic.
      text('auto', { lineHeight: { value: 100, units: 'PERCENT' } }),
      text('percent', { lineHeight: { value: 150, units: 'PERCENT' } }),
      text('raw', { lineHeight: { value: 1.25, units: 'RAW' } }),
      text('pixel spacing', { letterSpacing: { value: 2, units: 'PIXELS' } }),
      // A first line laid out shorter than the line height was laid out at another one, unless
      // its own range sets a line height.
      text('abc', {
        lineHeight: { value: 30, units: 'PIXELS' },
        derivedTextData: { baselines: [baseline({ lineHeight: 20 })] }
      }),
      text('abc', {
        lineHeight: { value: 30, units: 'PIXELS' },
        derivedTextData: { baselines: [baseline({ lineHeight: 40 })] }
      }),
      text('abc', {
        lineHeight: { value: 30, units: 'PIXELS' },
        textData: {
          characters: 'abc',
          characterStyleIDs: [0, 1, 1],
          styleOverrideTable: [{ styleID: 1, lineHeight: { value: 20, units: 'PIXELS' } }]
        },
        derivedTextData: { baselines: [baseline({ lineHeight: 20 })] }
      }),
      text('abc', {
        lineHeight: { value: 30, units: 'PIXELS' },
        textData: {
          characters: 'abc',
          characterStyleIDs: [0, 0, 2],
          styleOverrideTable: [{ styleID: 1, lineHeight: { value: 20, units: 'PIXELS' } }]
        },
        derivedTextData: { baselines: [baseline({ lineHeight: 20 })] }
      }),
      // What Figma laid out: its size, and how tall its lines came out when they do not grow it.
      text('lines', {
        derivedTextData: {
          layoutSize: { x: 90, y: 44 },
          baselines: [baseline({ lineY: -2 }), baseline({ position: { x: 0, y: 36 }, lineY: 22 })]
        }
      }),
      text('grown', {
        textAutoResize: 'WIDTH_AND_HEIGHT',
        derivedTextData: { layoutSize: { x: 90, y: 44 }, baselines: [baseline({})] }
      }),
      text('no line y', {
        derivedTextData: { baselines: [baseline({}), baseline({ position: { x: 0, y: 40 } })] }
      }),
      text('empty', { derivedTextData: { baselines: [] } }),
      text('direction', {
        pluginData: [{ pluginID: 'open-pencil', key: 'textDirection', value: 'RTL' }]
      }),
      text('unknown direction', {
        pluginData: [{ pluginID: 'open-pencil', key: 'textDirection', value: 'sideways' }]
      }),
      text('nan', { fontSize: Number.NaN, paragraphSpacing: Number.POSITIVE_INFINITY }),
      { type: 'FRAME', size: { x: 10, y: 10 } },
      // A FigJam shape with text: its kind, the height it was given, and whether it keeps it.
      { type: 'SHAPE_WITH_TEXT', size: { x: 80, y: 40 } },
      {
        type: 'SHAPE_WITH_TEXT',
        size: { x: 80, y: 40 },
        shapeWithTextType: 'DIAMOND',
        shapeUserHeight: 64,
        shapeTruncates: true
      },
      {
        type: 'SHAPE_WITH_TEXT',
        size: { x: 80, y: 40 },
        shapeWithTextType: 'ELLIPSE',
        shapeUserHeight: -5
      }
    ].map((record, index) => ({ guid: guid(10 + index), ...record })) as NodeChange[]
  )
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate reads paragraph styles, font variations, and features as the reader does', async () => {
  const text = (fields: Record<string, unknown>) => ({
    type: 'TEXT',
    size: { x: 100, y: 20 },
    ...fields
  })
  const axis = (tag: string) =>
    [...tag].reduce((value, letter) => ((value << 8) | letter.charCodeAt(0)) >>> 0, 0)
  const records = page(
    [
      text({
        textData: {
          characters: 'one\ntwo\nthree\nfour\nfive\nsix\nseven',
          lines: [
            { lineType: 'PLAIN', indentationLevel: 2 },
            { lineType: 'ORDERED_LIST', indentationLevel: 0 },
            { lineType: 'UNORDERED_LIST', indentationLevel: 9, styleId: 3 },
            { lineType: 'CHECKLIST', indentationLevel: 2, isLineChecked: true },
            { lineType: 'CHECKLIST', isLineChecked: false },
            { lineType: 'BLOCKQUOTE', styleId: 4 },
            { lineType: 'PLAIN', styleId: 9 },
            { lineType: 'PLAIN' }
          ],
          styleOverrideTable: [
            { styleID: 3, listSpacing: 6, paragraphSpacing: 10, paragraphIndent: 2 },
            { styleID: 4, paragraphSpacing: 12 }
          ]
        }
      }),
      // Plain paragraphs at the end keep no entry, and with nothing but those, none at all.
      text({
        textData: {
          characters: 'a\nb',
          lines: [{ lineType: 'PLAIN' }, { lineType: 'PLAIN' }]
        }
      }),
      text({ textData: { characters: 'a', lines: [] } }),
      text({
        fontVariations: [
          { axisTag: axis('wght'), value: 650 },
          { axisName: 'Optical size', value: 14 },
          { axisTag: axis('wdth') },
          { value: 3 },
          { axisName: '', value: 1 }
        ]
      }),
      text({
        fontVariantCommonLigatures: false,
        fontVariantSlashedZero: true,
        fontVariantNumericFigure: 'LINING',
        fontVariantNumericSpacing: 'TABULAR',
        fontVariantNumericFraction: 'NORMAL',
        fontVariantCaps: 'ALL_SMALL',
        toggledOnOTFeatures: ['SS01', 'LIGA', 'PCAP', 'CASE'],
        toggledOffOTFeatures: ['ZERO', 'SS02', 'CASE']
      }),
      text({ fontVariantCaps: 'TITLING', fontVariantOrdinal: false }),
      text({ fontVariantCaps: 'NORMAL' })
    ].map((record, index) => ({ guid: guid(10 + index), ...record })) as NodeChange[]
  )
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate reads the style runs of text as the reader does', async () => {
  const bound = (variableField: string, id: number, resolvedDataType = 'FLOAT') => ({
    variableField,
    variableData: {
      dataType: 'ALIAS',
      resolvedDataType,
      value: { alias: { guid: guid(id) } }
    }
  })
  const red = { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
  const style = (id: number) => ({ guid: guid(id) })
  const face = (family: string, styleName: string) => ({
    family,
    style: styleName,
    postscript: ''
  })
  const text = (characters: string, ids: number[], table: unknown[], fields = {}) => ({
    type: 'TEXT',
    size: { x: 100, y: 20 },
    fontName: face('Inter', 'Regular'),
    textData: { characters, characterStyleIDs: ids, styleOverrideTable: table },
    ...fields
  })
  const mine = (key: string, value: unknown) => ({
    pluginID: 'open-pencil',
    key,
    value: typeof value === 'string' ? value : JSON.stringify(value)
  })
  const records = page(
    [
      text(
        'abcdefghij',
        [0, 1, 1, 0, 2, 2, 2, 3, 3, 0],
        [
          {
            styleID: 1,
            fontName: face('Roboto', 'Bold Italic'),
            fontSize: 20,
            letterSpacing: { value: 2, units: 'PIXELS' },
            lineHeight: { value: 30, units: 'PIXELS' },
            detachOpticalSizeFromFontSize: true,
            fontVariations: [{ axisName: 'wght', value: 700 }],
            toggledOnOTFeatures: ['LIGA']
          },
          {
            styleID: 2,
            textDecoration: 'STRIKETHROUGH',
            textDecorationStyle: 'DOTTED',
            textDecorationThickness: { value: 3, units: 'PIXELS' },
            textDecorationSkipInk: false,
            textUnderlineOffset: { value: 2, units: 'PIXELS' },
            textDecorationFillPaints: [red],
            fillPaints: [red],
            textCase: 'UPPER',
            lineHeight: { value: 100, units: 'PERCENT' }
          },
          // Without a mark of its own, a style is no run; with none left, a fill is.
          { styleID: 3, fillPaints: [] },
          { styleID: 4 },
          { styleID: 0, fontSize: 99 },
          { fontSize: 98 }
        ]
      ),
      // Characters of a style with an override whose face the glyphs measured.
      text('ab', [1, 0], [{ styleID: 1, fontName: face('Avenir', 'Book') }], {
        derivedTextData: {
          fontMetaData: [
            {
              key: face('Avenir', 'Book'),
              fontWeight: 350,
              fontStyle: 'NORMAL'
            }
          ]
        }
      }),
      // Links on ranges: to a URL, a node, neither, and unset.
      text(
        'abcd',
        [1, 2, 3, 4],
        [
          { styleID: 1, hyperlink: { url: 'https://example.com' } },
          { styleID: 2, hyperlink: { guid: guid(77) } },
          { styleID: 3, hyperlink: { url: '' }, fontSize: 9 },
          { styleID: 4, hyperlink: { guid: { sessionID: 4294967295, localID: 4294967295 } } }
        ]
      ),
      // A link on the text goes on every character that has none of its own.
      text(
        'abcdef',
        [0, 1, 1, 2],
        [
          { styleID: 1, fontSize: 12 },
          { styleID: 2, hyperlink: { url: 'https://other.example' } }
        ],
        { hyperlink: { url: 'https://text.example' } }
      ),
      text('abc', [], [{ styleID: 1, fontSize: 12 }], {
        hyperlink: { url: 'https://text.example' }
      }),
      // Text is measured in UTF-16 units, so a character outside the plane counts as two.
      text('a😀b', [1], [{ styleID: 1, fontSize: 12 }], {
        hyperlink: { guid: guid(78) }
      }),
      // Shared styles a range names are its own only where they differ from the text's.
      text(
        'abcd',
        [1, 2, 3, 4],
        [
          { styleID: 1, styleIdForText: style(50), styleIdForFill: style(51) },
          { styleID: 2, styleIdForText: style(52) },
          { styleID: 3, styleIdForFill: {} },
          { styleID: 4, styleIdForText: { guid: { sessionID: 4294967295, localID: 4294967295 } } }
        ],
        { styleIdForText: style(50), styleIdForFill: style(53) }
      ),
      // Variables a range binds: by its record, by plugin data, and by its fills.
      text(
        'abcde',
        [1, 2, 3, 4, 5],
        [
          {
            styleID: 1,
            fontSize: 12,
            variableConsumptionMap: {
              entries: [
                bound('FONT_SIZE', 60),
                bound('FONT_FAMILY', 61, 'STRING'),
                bound('FONT_STYLE', 62, 'STRING'),
                bound('LINE_HEIGHT', 63),
                bound('LETTER_SPACING', 64),
                bound('PARAGRAPH_SPACING', 65),
                bound('PARAGRAPH_INDENT', 66),
                bound('OPACITY', 67)
              ]
            }
          },
          {
            styleID: 2,
            fillPaints: [
              {
                ...red,
                colorVar: {
                  dataType: 'ALIAS',
                  resolvedDataType: 'COLOR',
                  value: { alias: { guid: guid(68) } }
                }
              },
              red
            ]
          },
          { styleID: 3, fontSize: 12 },
          { styleID: 4, fontSize: 12 },
          { styleID: 5, fontSize: 12 }
        ],
        {
          pluginData: [
            mine('textRunBindings', {
              '1': { fontSize: 'from-plugin', lineHeight: 'plugin-line', ignored: 4 },
              '3': { fontFamily: 'family-var' },
              '4': 'not an object',
              named: { fontSize: 'x' }
            })
          ]
        }
      ),
      text('ab', [1, 1], [{ styleID: 1, fontSize: 12 }], {
        pluginData: [mine('textRunBindings', '[1]')]
      }),
      text('ab', [1, 1], [{ styleID: 1, fontSize: 12 }], {
        pluginData: [mine('textRunBindings', { '1': { fontSize: 'v' } })]
      }),
      text('ab', [1, 1], [{ styleID: 1 }])
    ].map((record, index) => ({ guid: guid(10 + index), ...record })) as NodeChange[]
  )
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate reads the glyphs Figma saved with a text as the reader does', async () => {
  const blobs = [new Uint8Array([1, 2, 3]), new Uint8Array([]), new Uint8Array([0xab, 0xcd])]
  const glyph = (fields: Record<string, unknown>) => ({
    commandsBlob: 0,
    position: { x: 1, y: 14 },
    fontSize: 10,
    firstCharacter: 0,
    advance: 0.5,
    ...fields
  })
  const baseline = (y: number) => ({
    position: { x: 0, y },
    width: 50,
    lineHeight: 20,
    lineAscent: 14,
    firstCharacter: 0,
    endCharacter: 3
  })
  const text = (characters: string, derivedTextData: Record<string, unknown>) => ({
    type: 'TEXT',
    size: { x: 100, y: 20 },
    textData: { characters },
    derivedTextData
  })
  const records = page(
    [
      text('abc', {
        baselines: [baseline(14), baseline(34)],
        glyphs: [
          glyph({}),
          glyph({ commandsBlob: 2, position: { x: 7, y: 14 }, firstCharacter: 1, rotation: -0.5 }),
          // An empty outline is still one; an advance that is not a number is none.
          glyph({ commandsBlob: 1, advance: Number.NaN, firstCharacter: 2 })
        ]
      }),
      text('abc', { glyphs: [glyph({}), glyph({ commandsBlob: 7 })] }),
      text('abc', { glyphs: [glyph({}), glyph({ commandsBlob: undefined })] }),
      // Truncated text hides its glyphs from where it is cut.
      text('abcd', {
        truncationStartIndex: 2,
        glyphs: [glyph({}), glyph({ firstCharacter: 1 }), glyph({ firstCharacter: 2 })]
      }),
      text('abcd', { truncationStartIndex: 9, glyphs: [glyph({}), glyph({ firstCharacter: 1 })] }),
      text('abcd', { truncationStartIndex: -1, glyphs: [glyph({})] }),
      // Emoji keep their code points, and the Noto image set where they name it.
      text('😀', {
        glyphs: [
          glyph({ emojiCodePoints: [128512], emojiImageSet: 'NOTO' }),
          glyph({ emojiCodePoints: [128512], emojiImageSet: 'APPLE' }),
          glyph({ emojiCodePoints: [], emojiImageSet: 'NOTO' })
        ]
      }),
      // Open Canvas wrote text without glyphs as one unwrapped line, with a map one longer.
      text('ab', {
        baselines: [baseline(14)],
        logicalIndexToCharacterOffsetMap: [0, 1, 2],
        glyphs: [glyph({}), glyph({ firstCharacter: 1 })]
      }),
      text('ab', {
        baselines: [baseline(14)],
        logicalIndexToCharacterOffsetMap: [0, 1, 2],
        glyphs: [glyph({}), glyph({ position: { x: 1, y: 30 } })]
      }),
      text('ab', {
        baselines: [baseline(14)],
        logicalIndexToCharacterOffsetMap: [0, 1],
        glyphs: [glyph({})]
      }),
      text('😀', {
        baselines: [baseline(14)],
        logicalIndexToCharacterOffsetMap: [0, 1, 2],
        glyphs: [glyph({})]
      }),
      text('ab', { glyphs: [] }),
      { type: 'FRAME', size: { x: 10, y: 10 } }
    ].map((record, index) => ({ guid: guid(10 + index), ...record })) as NodeChange[]
  )
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records, blobs)))
})

test('the scene graph crate reads layout direction, relative sizes, and timelines as the reader does', async () => {
  const mine = (key: string, value: unknown) => ({
    pluginID: 'open-pencil',
    key,
    value: typeof value === 'string' ? value : JSON.stringify(value)
  })
  const relative = (fields: Record<string, unknown>, size = { x: 100, y: 50 }) => ({
    type: 'FRAME',
    size,
    pluginData: [mine('relativeSize', fields)]
  })
  const width = { percent: 50, basis: 'PARENT', size: 100 }
  const height = { percent: 25, basis: 'VIEWPORT', size: 50 }
  const records = page(
    [
      { type: 'FRAME', pluginData: [mine('layoutDirection', 'RTL')] },
      { type: 'FRAME', pluginData: [mine('layoutDirection', 'LTR')] },
      { type: 'FRAME', pluginData: [mine('layoutDirection', 'sideways')] },
      { type: 'FRAME' },
      relative({ width, height }),
      // A share counts only while the layer is the size it was laid out at, to a float32.
      relative({ width, height }, { x: 100.004, y: 80 }),
      relative({ width, height }, { x: 100.5, y: 50 }),
      relative({ width: { ...width, size: 0.1 } }, { x: Math.fround(0.1), y: 1 }),
      // A value that does not read drops both sides.
      relative({ width, height: { ...height, basis: 'SCREEN' } }),
      relative({ width: { ...width, percent: 10001 }, height }),
      relative({ width: { ...width, size: -1 }, height }),
      relative({ width: { percent: 5, basis: 'PARENT' }, height }),
      relative({ width: 'wide' }),
      relative({}),
      { type: 'FRAME', size: { x: 100, y: 50 }, pluginData: [mine('relativeSize', '[1]')] },
      { type: 'FRAME', pluginData: [mine('relativeSize', '{')] },
      // A timeline: a duration alone, playback switches alone, and both.
      { type: 'FRAME', timelineDuration: 3_500_000n },
      { type: 'FRAME', timelineDuration: 0n },
      { type: 'FRAME', videoPlayback: { autoplay: false } },
      { type: 'FRAME', videoPlayback: { mediaLoop: false, muted: true } },
      { type: 'FRAME', videoPlayback: {} },
      {
        type: 'FRAME',
        timelineDuration: 1_000_000n,
        videoPlayback: { autoplay: false, muted: true }
      }
    ].map((record, index) => ({ guid: guid(10 + index), ...record })) as NodeChange[]
  )
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate reads lettering on a path and grows its box as the reader does', async () => {
  // A path's commands: a move to the first point and a line to each of the others.
  const commands = (...points: [number, number][]) => {
    const bytes = new Uint8Array(points.length * 9)
    const view = new DataView(bytes.buffer)
    for (const [index, [x, y]] of points.entries()) {
      bytes[index * 9] = index === 0 ? 1 : 2
      view.setFloat32(index * 9 + 1, x, true)
      view.setFloat32(index * 9 + 5, y, true)
    }
    return bytes
  }
  // A triangle whose second segment is the one the text starts on.
  const marked = encodeVectorNetworkBlob(triangleNetwork())
  new DataView(marked.buffer).setUint32(12 + 3 * 12 + 28, 0x1ff_ffff, true)
  const blobs = [
    encodeVectorNetworkBlob(lineNetwork()), // 0
    marked, // 1
    marked.slice(0, 40), // 2: cut short
    commands([2, 2], [90, 40]), // 3: inside a 100 by 50 box
    commands([-30, -12], [60, 20]), // 4: spills past the left and top
    commands([10, 10], [140, 90]), // 5: spills past the right and bottom
    commands([-5, 4], [130, 60]), // 6: spills past all four sides
    new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0]), // 7: cut short in a quad
    new Uint8Array([9, 1, 2, 3]), // 8: an unknown command
    new Uint8Array() // 9
  ]
  const mine = (key: string, value: unknown) => ({
    pluginID: 'open-pencil',
    key,
    value: JSON.stringify(value)
  })
  const turned = { m00: 1, m01: 0, m02: 30, m10: 0, m11: 1, m12: 20 }
  const glyph = (x: number, y: number, fontSize?: number) => ({
    commandsBlob: 3,
    position: { x, y },
    firstCharacter: 0,
    ...(fontSize !== undefined && { fontSize })
  })
  const path = (fields: Record<string, unknown> = {}, data: Record<string, unknown> = {}) => ({
    type: 'TEXT_PATH',
    size: { x: 100, y: 50 },
    transform: turned,
    textData: { characters: 'ab' },
    vectorData: { vectorNetworkBlob: 0, normalizedSize: { x: 100, y: 50 }, ...data },
    ...fields
  })
  const geometry = (blob: number) => ({
    fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: blob }]
  })
  const records = page(
    [
      // The path and where the text starts on it.
      path(),
      path({ textPathStart: { tValue: 0.25, forward: false } }),
      path({ textPathStart: { forward: true } }),
      path({}, { vectorNetworkBlob: 1 }),
      // A path that does not read leaves the layer a plain text.
      path({}, { vectorNetworkBlob: 2 }),
      path({}, { vectorNetworkBlob: 99 }),
      path({}, { normalizedSize: { x: 0, y: 50 } }),
      path({}, { normalizedSize: { x: 100, y: -1 } }),
      path({}, { normalizedSize: undefined }),
      path({ vectorData: undefined }),
      { ...path(), type: 'TEXT' },
      // Outlines inside the box leave it as it is; those past it grow it and move with it.
      path(geometry(3)),
      path(geometry(4)),
      path(geometry(5)),
      path(geometry(6)),
      path({ ...geometry(4), strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: 5 }] }),
      path({ strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: 6 }] }),
      // A blob cut short or with an unknown command counts up to where it stops; an empty one is
      // left out.
      path(geometry(7)),
      path(geometry(8)),
      path(geometry(9)),
      // Glyphs pad the box by their font size.
      path({ derivedTextData: { glyphs: [glyph(1, 14, 10), glyph(90, 20, 16)] } }),
      path({ derivedTextData: { glyphs: [glyph(-8, 3, 12), glyph(95, 48, 20)] } }),
      path({ derivedTextData: { glyphs: [glyph(-8, -3), glyph(95, 48, 0)] } }),
      path({ ...geometry(4), derivedTextData: { glyphs: [glyph(-8, 3, 12), glyph(5, 5, 4)] } }),
      // A box an Open Canvas document saved replaces the rebuilt size, from the grown place.
      path({
        ...geometry(4),
        pluginData: [mine('textPathBox', { x: 2, y: 3, width: 60, height: 40 })]
      }),
      path({
        ...geometry(5),
        pluginData: [mine('textPathBox', { x: 2, y: 3, width: 60, height: 40 })]
      }),
      path({ pluginData: [mine('textPathBox', { x: 2, y: 3, width: 60, height: 40 })] }),
      path({
        ...geometry(4),
        pluginData: [mine('textPathBox', { x: 2, y: 3, width: 0, height: 40 })]
      }),
      path({ ...geometry(4), pluginData: [mine('textPathBox', { x: 2, y: 3, width: 60 })] }),
      path({ ...geometry(4), pluginData: [mine('textPathBox', 'wide')] }),
      {
        type: 'TEXT',
        size: { x: 100, y: 50 },
        ...geometry(4),
        pluginData: [mine('textPathBox', { x: 2, y: 3, width: 60, height: 40 })]
      }
    ].map((record, index) => ({ guid: guid(10 + index), ...record })) as NodeChange[]
  )
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records, blobs)))
})

test('the scene graph crate reads slide settings as the reader does', async () => {
  const text = (value: string) => ({ type: 'text', text: value })
  const item = (...children: unknown[]) => ({ type: 'listitem', children })
  const list = (...children: unknown[]) => ({ type: 'list', children })
  const notes = (...children: unknown[]) => JSON.stringify({ root: { type: 'root', children } })
  const alias = (id: number) => ({
    dataType: 'ALIAS',
    resolvedDataType: 'FLOAT',
    value: { alias: { guid: guid(id) } }
  })
  const interaction = (
    action: Record<string, unknown> = {},
    event: Record<string, unknown> = { interactionType: 'ON_CLICK' },
    fields: Record<string, unknown> = {}
  ) => ({
    event,
    actions: [
      {
        navigationType: 'NAVIGATE',
        transitionType: 'DISSOLVE',
        transitionDuration: 0.3,
        easingType: 'OUT_CUBIC',
        ...action
      }
    ],
    ...fields
  })
  const slide = (fields: Record<string, unknown>) => ({ type: 'SLIDE', ...fields })
  const records = page(
    [
      slide({}),
      slide({ isSkippedSlide: true }),
      slide({ isSkippedSlide: false }),
      // Notes: a nested list, line breaks, empty paragraphs, and what does not read.
      slide({
        slideSpeakerNotes: notes(
          list(item(text('A')), item(list(item(text('B')), item(text('C'))))),
          { type: 'paragraph', children: [text('D'), { type: 'linebreak' }, text('E')] },
          { type: 'paragraph', children: [] }
        )
      }),
      slide({ slideSpeakerNotes: '{' }),
      slide({ slideSpeakerNotes: JSON.stringify({ root: { children: [{ text: 1 }] } }) }),
      slide({ slideSpeakerNotes: JSON.stringify({ children: [] }) }),
      // Transitions: the styles, instant, and ones the reader does not take.
      slide({ prototypeInteractions: [interaction()] }),
      slide({
        prototypeInteractions: [interaction({ transitionType: 'INSTANT_TRANSITION' })]
      }),
      slide({ prototypeInteractions: [interaction({ transitionType: 'PUSH_FROM_LEFT' })] }),
      slide({ prototypeInteractions: [interaction({ transitionType: 'SMART_ANIMATE' })] }),
      slide({ prototypeInteractions: [interaction({ transitionType: 'FADE' })] }),
      slide({ prototypeInteractions: [interaction({ navigationType: 'OVERLAY' })] }),
      slide({ prototypeInteractions: [interaction({}, { interactionType: 'MOUSE_IN' })] }),
      slide({
        prototypeInteractions: [{ event: { interactionType: 'ON_CLICK' }, actions: [] }]
      }),
      slide({ prototypeInteractions: [{ actions: interaction().actions }] }),
      slide({ prototypeInteractions: [interaction({}, undefined, { isDeleted: true })] }),
      // The first interaction that reads wins; deleted and unreadable ones are passed.
      slide({
        prototypeInteractions: [
          interaction({}, undefined, { isDeleted: true }),
          interaction({ transitionType: 'FADE' }),
          interaction({ transitionType: 'MOVE_FROM_TOP', transitionDuration: 0.5 }),
          interaction({ transitionType: 'PUSH_FROM_TOP' })
        ]
      }),
      // Timing and numbers a 32-bit float keeps as the decimal it was written from.
      slide({
        prototypeInteractions: [
          interaction(
            { transitionDuration: Math.fround(0.1) },
            { interactionType: 'AFTER_TIMEOUT', transitionTimeout: Math.fround(2.3) }
          )
        ]
      }),
      slide({
        prototypeInteractions: [
          interaction({ transitionDuration: undefined }, { interactionType: 'AFTER_TIMEOUT' })
        ]
      }),
      // Easings: presets, custom curves and springs, and ones that fall back.
      ...[
        'IN_CUBIC',
        'INOUT_CUBIC',
        'LINEAR',
        'IN_BACK_CUBIC',
        'OUT_BACK_CUBIC',
        'INOUT_BACK_CUBIC',
        'SPRING',
        'GENTLE_SPRING',
        'SPRING_PRESET_ONE',
        'SPRING_PRESET_TWO',
        'SPRING_PRESET_THREE',
        'HOLD',
        'EASE_IN',
        'CUSTOM_CUBIC',
        'CUSTOM_SPRING'
      ].map((easingType) => slide({ prototypeInteractions: [interaction({ easingType })] })),
      slide({
        prototypeInteractions: [
          interaction({
            easingType: 'CUSTOM_CUBIC',
            easingFunction: [Math.fround(0.2), 0, Math.fround(0.8), Math.fround(1.4)]
          })
        ]
      }),
      slide({
        prototypeInteractions: [
          interaction({ easingType: 'CUSTOM_CUBIC', easingFunction: [0.25, 0.5, 0.75] })
        ]
      }),
      slide({
        prototypeInteractions: [
          interaction({ easingType: 'CUSTOM_SPRING', easingFunction: [1, 300, 20, 0] })
        ]
      }),
      slide({
        prototypeInteractions: [
          interaction({ easingType: 'CUSTOM_SPRING', easingFunction: [1, 300] })
        ]
      }),
      slide({ prototypeInteractions: [interaction({ easingType: undefined })] }),
      // Variables the duration, easing, and delay follow.
      slide({
        prototypeInteractions: [
          interaction(
            { transitionDurationVar: alias(70), easingVar: alias(71) },
            {
              interactionType: 'AFTER_TIMEOUT',
              transitionTimeout: 1,
              transitionTimeoutVar: alias(72)
            }
          )
        ]
      }),
      slide({
        prototypeInteractions: [
          interaction({
            transitionDurationVar: { dataType: 'FLOAT', value: { floatValue: 1 } },
            easingVar: { dataType: 'ALIAS' }
          })
        ]
      }),
      // Only a slide has settings.
      {
        type: 'FRAME',
        slideSpeakerNotes: notes(text('not a slide')),
        isSkippedSlide: true,
        prototypeInteractions: [interaction()]
      }
    ].map((record, index) => ({ guid: guid(10 + index), ...record })) as NodeChange[]
  )
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate reads the variables records bind and their scales as the reader does', async () => {
  const mine = (key: string, value: unknown) => ({
    pluginID: 'open-pencil',
    key,
    value: typeof value === 'string' ? value : JSON.stringify(value)
  })
  const alias = (id: number, resolvedDataType = 'FLOAT') => ({
    dataType: 'ALIAS',
    resolvedDataType,
    value: { alias: { guid: guid(id) } }
  })
  const times = (id: number, factor: number) => ({
    dataType: 'EXPRESSION',
    resolvedDataType: 'FLOAT',
    value: {
      expressionValue: {
        expressionFunction: 'MULTIPLY',
        expressionArguments: [{ value: { floatValue: factor } }, alias(id)]
      }
    }
  })
  const keyframed = (id: number) => ({
    dataType: 'EXPRESSION',
    resolvedDataType: 'FLOAT',
    value: {
      expressionValue: {
        expressionFunction: 'KEYFRAME',
        expressionArguments: [alias(id), { value: { floatValue: 0 } }]
      }
    }
  })
  const entries = (...list: [string, unknown][]) => ({
    variableConsumptionMap: {
      entries: list.map(([variableField, variableData]) => ({ variableField, variableData }))
    }
  })
  const red = { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
  const shadow = (fields: Record<string, unknown>) => ({
    type: 'DROP_SHADOW',
    color: { r: 0, g: 0, b: 0, a: 1 },
    offset: { x: 0, y: 2 },
    radius: 4,
    visible: true,
    ...fields
  })
  const records = page(
    [
      {
        type: 'FRAME',
        size: { x: 10, y: 10 },
        ...entries(
          ['CORNER_RADIUS', alias(40)],
          ['OPACITY', times(41, 50)],
          ['WIDTH', times(42, 2)],
          ['VISIBLE', alias(43, 'BOOLEAN')],
          ['TEXT_DATA', alias(44, 'STRING')],
          ['FONT_FAMILY', alias(45, 'STRING')],
          ['ROTATION', keyframed(46)],
          ['STACK_SPACING', { dataType: 'FLOAT', value: { floatValue: 8 } }],
          ['HEIGHT', times(47, 0.5)]
        )
      },
      // Open Canvas's own bindings stand until the record's entries replace or clear them.
      {
        type: 'FRAME',
        size: { x: 10, y: 10 },
        pluginData: [
          mine('boundVariables', {
            cornerRadius: 'saved-radius',
            width: 'saved-width',
            height: 'saved-height',
            'fills/0/color': 'saved-fill',
            'strokes/0/color': 'saved-stroke',
            'effects/0/radius': 'saved-effect',
            opacity: 7
          })
        ],
        ...entries(
          ['CORNER_RADIUS', alias(40)],
          ['WIDTH', { dataType: 'FLOAT', value: { floatValue: 3 } }],
          ['HEIGHT', { dataType: 'ALIAS' }]
        )
      },
      // Paints and effects decide their own bindings once the record has them.
      {
        type: 'FRAME',
        size: { x: 10, y: 10 },
        pluginData: [
          mine('boundVariables', {
            'fills/0/color': 'saved-fill',
            'strokes/0/color': 'saved-stroke',
            'effects/1/radius': 'saved-effect'
          })
        ],
        fillPaints: [{ ...red, colorVar: alias(50, 'COLOR') }, red],
        effects: []
      },
      {
        type: 'FRAME',
        size: { x: 10, y: 10 },
        pluginData: [mine('boundVariables', { 'strokes/0/color': 'saved-stroke' })],
        strokePaints: [red, { ...red, colorVar: keyframed(51) }]
      },
      {
        type: 'FRAME',
        size: { x: 10, y: 10 },
        effects: [
          shadow({ colorVar: alias(52, 'COLOR'), radiusVar: times(53, 2), xVar: alias(54) }),
          { type: 'FOREGROUND_BLUR', radius: 3, visible: true, radiusVar: alias(55) },
          { type: 'BACKGROUND_BLUR', radius: 3, visible: true, colorVar: alias(56, 'COLOR') },
          shadow({ spreadVar: times(57, 1.0000001), yVar: alias(58) })
        ]
      },
      // A text style binds its face and paragraph fields too.
      {
        type: 'TEXT',
        styleType: 'TEXT',
        size: { x: 10, y: 10 },
        ...entries(
          ['FONT_SIZE', alias(60)],
          ['FONT_STYLE', alias(61)],
          ['PARAGRAPH_SPACING', alias(62)],
          ['PARAGRAPH_INDENT', alias(63)],
          ['LINE_HEIGHT', times(64, 1.5)]
        )
      },
      {
        type: 'TEXT',
        styleType: 'TEXT',
        size: { x: 10, y: 10 },
        pluginData: [
          mine('boundVariables', { fontStyle: 'saved-style', fontWeight: 'saved-weight' })
        ],
        ...entries(['FONT_STYLE', alias(65, 'STRING')])
      },
      {
        type: 'TEXT',
        styleType: 'TEXT',
        size: { x: 10, y: 10 },
        pluginData: [
          mine('boundVariables', { fontStyle: 'saved-style', fontWeight: 'saved-weight' })
        ],
        ...entries(['FONT_STYLE', { dataType: 'STRING', value: { stringValue: 'Bold' } }])
      },
      // Outside a text style those fields bind nothing, and a record's own text is a layer's.
      {
        type: 'TEXT',
        size: { x: 10, y: 10 },
        ...entries(
          ['FONT_STYLE', alias(66)],
          ['PARAGRAPH_SPACING', alias(67)],
          ['FONT_SIZE', alias(68)]
        )
      },
      { type: 'FRAME', size: { x: 10, y: 10 }, pluginData: [mine('boundVariables', '[1]')] },
      { type: 'FRAME', size: { x: 10, y: 10 }, pluginData: [mine('boundVariables', '{')] }
    ].map((record, index) => ({ guid: guid(10 + index), ...record })) as NodeChange[]
  )
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})

test('the scene graph crate keeps the auto layout a record saved as the reader does', async () => {
  const records = page(
    [
      {
        type: 'FRAME',
        size: { x: 10, y: 10 },
        stackMode: 'HORIZONTAL',
        stackSpacing: 8,
        stackPadding: 4,
        stackPaddingRight: 5,
        stackPaddingBottom: 6,
        stackVerticalPadding: 7,
        stackHorizontalPadding: 9,
        stackCounterAlign: 'CENTER',
        stackJustify: 'SPACE_BETWEEN',
        stackCounterAlignItems: 'MAX',
        stackCounterAlignContent: 'SPACE_BETWEEN',
        stackPrimaryAlignItems: 'CENTER',
        stackPrimarySizing: 'RESIZE_TO_FIT',
        stackCounterSizing: 'FIXED',
        stackWrap: 'WRAP',
        stackPositioning: 'ABSOLUTE',
        stackChildPrimaryGrow: 1,
        stackChildAlignSelf: 'STRETCH',
        stackCounterSpacing: 3,
        bordersTakeSpace: true,
        stackReverseZIndex: true
      },
      // Figma saves NaN while the space between wrapped lines follows the item spacing.
      { type: 'FRAME', stackMode: 'VERTICAL', stackCounterSpacing: Number.NaN },
      { type: 'FRAME', stackSpacing: Number.POSITIVE_INFINITY },
      { type: 'FRAME' }
    ].map((record, index) => ({ guid: guid(10 + index), ...record })) as NodeChange[]
  )
  await expectCrateConvertsAsReader(new Uint8Array(await figArchiveOf(records)))
})
