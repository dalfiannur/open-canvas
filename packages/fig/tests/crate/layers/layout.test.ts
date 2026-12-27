import { test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { expectCrateConvertsAsReader, page } from '#fig-tests/helpers/scene-graph-crate/records'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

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
