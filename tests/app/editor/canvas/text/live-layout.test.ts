import { afterAll, afterEach, beforeAll, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { pressInCanvasText, typeInCanvasText } from '#tests/helpers/components/canvas-view'
import { installLibraryDom, until } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { openTextCanvas, type TextCanvas } from '#tests/helpers/components/text-canvas'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: TextCanvas
afterEach(() => canvas.unmount())

// Figma desktop 126 grows a Hug frame with its label as the label is typed, and keeps it fitting
// through undo and redo.
test('a Hug frame grows with its label while it is typed', async () => {
  canvas = await openTextCanvas()
  const { graph } = canvas.store
  const sizes = () => {
    const text = expectDefined(
      [...graph.getAllNodes()].find((node) => node.type === 'TEXT'),
      'text'
    )
    const frame = expectDefined(graph.getNode(expectDefined(text.parentId, 'frame')), 'frame')
    return { id: text.id, text: text.width, frame: frame.width }
  }
  /** Waits for the text to be measured and its Hug frame to follow, which the layout does after a tick. */
  const fits = (what: string, grown: (text: number) => boolean) =>
    until(
      canvas.typing,
      () => grown(sizes().text) && sizes().frame === sizes().text,
      `the frame to fit ${what}`
    )

  canvas.press('KeyT')
  canvas.click(300, 300)
  // The textarea's listeners bind on the tick after the text opens.
  await canvas.settle()
  typeInCanvasText('Hi')
  pressInCanvasText('Escape')
  // Shift+A wraps the text in an auto layout frame that hugs it.
  canvas.press('KeyA', { shiftKey: true })
  await fits('the label', (text) => text > 0 && text < 100)
  const wrapped = sizes()

  canvas.store.select([wrapped.id])
  canvas.store.startTextEditing(wrapped.id)
  await canvas.settle()
  pressInCanvasText('End')
  typeInCanvasText(' there, a longer label')
  await fits('the typed label', (text) => text > wrapped.text)
  pressInCanvasText('Escape')
  await fits('the committed label', (text) => text > wrapped.text)
  const committed = sizes()

  canvas.pressMod('KeyZ')
  await fits('the undone label', (text) => text === wrapped.text)
  canvas.pressMod('KeyZ', { shiftKey: true })
  await fits('the redone label', (text) => text === committed.text)
})
