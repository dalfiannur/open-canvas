import { expect, test } from 'bun:test'

import { editingWorldFixture } from '#core-tests/editor/text/helpers'

import { expectDefined } from '@open-pencil/test-support/assert'

const openEditing = editingWorldFixture()

test.each([
  { horizontal: 'CENTER', vertical: 'CENTER' },
  { horizontal: 'RIGHT', vertical: 'CENTER' },
  { horizontal: 'LEFT', vertical: 'BOTTOM' }
] as const)(
  'the selection of $horizontal, $vertical aligned text follows the rendered text',
  async ({ horizontal, vertical }) => {
    const { editor } = await openEditing({
      text: 'Aligned text',
      fontSize: 24,
      width: 220,
      height: 120,
      textAlignHorizontal: horizontal,
      textAlignVertical: vertical
    })
    expectDefined(editor.textEditor, 'text editor').selectAll()

    const [selection] = expectDefined(editor.textEditor, 'text editor').getSelectionRects()
    const rect = expectDefined(selection, `${vertical} selection rectangle`)
    expect(rect.y).toBeGreaterThan(vertical === 'BOTTOM' ? 80 : 35)
    // Within the box, to the half pixel: a line's metrics are fractional, the box's height whole.
    expect(rect.y + rect.height).toBeLessThan(120.5)
    if (horizontal === 'CENTER') expect(rect.x).toBeGreaterThan(20)
    if (horizontal === 'RIGHT') expect(rect.x).toBeGreaterThan(40)
  }
)
