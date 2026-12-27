import { test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { expectCrateConvertsAsReader, page } from '#fig-tests/helpers/scene-graph-crate/records'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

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
