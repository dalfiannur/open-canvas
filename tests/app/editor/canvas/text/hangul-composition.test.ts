import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { canvasTextInput } from '#tests/helpers/components/canvas-view'
import { installLibraryDom } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import { openTextCanvas, type TextCanvas } from '#tests/helpers/components/text-canvas'

beforeAll(installLibraryDom)
afterAll(uninstallDom)

let canvas: TextCanvas
afterEach(() => canvas.unmount())

async function startEmptyTextEdit() {
  canvas = await openTextCanvas()
  const { store } = canvas
  const id = store.createShape('TEXT', 120, 120, 280, 36)
  store.graph.updateNode(id, {
    text: '',
    fontSize: 32,
    fontFamily: 'Inter',
    textAutoResize: 'HEIGHT',
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
  })
  store.select([id])
  store.startTextEditing(id)
  return id
}

const textOf = (id: string) => canvas.store.graph.getNode(id)?.text

test('Hangul text input commits and lays out when the edit ends', async () => {
  const id = await startEmptyTextEdit()

  const input = canvasTextInput()
  input.value = '환경설정'
  input.dispatchEvent(new InputEvent('input', { data: '환경설정', inputType: 'insertText' }))
  canvas.click(20, 20)

  expect(canvas.store.state.editingTextId).toBeNull()
  expect(textOf(id)).toBe('환경설정')
  expect(canvas.store.graph.getNode(id)?.height).toBeGreaterThan(0)
})

test('Hangul composition updates the text before the IME commits', async () => {
  const id = await startEmptyTextEdit()
  const input = canvasTextInput()

  const update = (text: string) => {
    input.value = text
    input.dispatchEvent(new CompositionEvent('compositionupdate', { data: text }))
    input.dispatchEvent(
      new InputEvent('input', { data: text, inputType: 'insertCompositionText', isComposing: true })
    )
    return textOf(id)
  }

  input.dispatchEvent(new CompositionEvent('compositionstart'))
  const steps = [update('ㅎ'), update('하'), update('한')]
  input.dispatchEvent(new CompositionEvent('compositionend', { data: '한' }))
  const afterEnd = textOf(id)
  // Browsers follow the composition's end with the same text as a plain input.
  input.value = '한'
  input.dispatchEvent(new InputEvent('input', { data: '한', inputType: 'insertText' }))

  expect({
    steps,
    afterEnd,
    afterTrailingInput: textOf(id),
    editingTextId: canvas.store.state.editingTextId
  }).toEqual({
    steps: ['ㅎ', '하', '한'],
    afterEnd: '한',
    afterTrailingInput: '한',
    editingTextId: id
  })

  canvas.click(20, 20)
  expect(canvas.store.state.editingTextId).toBeNull()
  expect(textOf(id)).toBe('한')
})

test('a composition that ends with its text commits it', async () => {
  const id = await startEmptyTextEdit()
  const input = canvasTextInput()

  // Some browsers end a composition without updates before it, the text only in the field.
  input.dispatchEvent(new CompositionEvent('compositionstart'))
  input.value = '한글'
  input.dispatchEvent(new CompositionEvent('compositionend', { data: '한글' }))

  expect(textOf(id)).toBe('한글')
  expect(input.value).toBe('')
})
