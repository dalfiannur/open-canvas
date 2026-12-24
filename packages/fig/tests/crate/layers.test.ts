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
