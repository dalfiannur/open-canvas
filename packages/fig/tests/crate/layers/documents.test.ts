import { test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { expectCrateConvertsAsReader, page } from '#fig-tests/helpers/scene-graph-crate/records'
import { lineNetwork, triangleNetwork } from '#fig-tests/helpers/vector-network'

import { encodeVectorNetworkBlob } from '@open-pencil/fig/node-change'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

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
