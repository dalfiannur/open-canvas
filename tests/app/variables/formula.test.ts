import { expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import { typeText } from '#tests/helpers/components/code-editor'
import { openPopup, pressKey, pressMouse, wait } from '#tests/helpers/components/interact'
import { button, dialogNamed, optionTexts } from '#tests/helpers/components/query'
import {
  clickRow,
  formulaField,
  modUndo,
  need,
  settleSwap,
  storedVariableValue,
  useVariablesDialog,
  variableRow
} from '#tests/helpers/components/variables'

const open = useVariablesDialog()

/** A number and Boolean token, as a formula refers to them. */
function formulaStore() {
  const store = createEditorStore()
  const collection = store.graph.createCollection('Formula tokens')
  const base = store.graph.createVariable('base', 'FLOAT', collection.id, 4)
  const size = store.graph.createVariable('size', 'FLOAT', collection.id, 8)
  const enabled = store.graph.createVariable('enabled', 'BOOLEAN', collection.id, true)
  const visible = store.graph.createVariable('visible', 'BOOLEAN', collection.id, true)
  return { store, collection, base, size, enabled, visible }
}

test('a number field takes literals, references and formulas, and reports errors on commit', async () => {
  const { store, base } = formulaStore()
  const panel = await open(store)
  await clickRow(panel, variableRow('size'))
  const value = formulaField('Value')
  expect(value.text()).toBe('8')

  value.fill('{base} * 3')
  await settleSwap(panel)
  expect(value.result()).toBe('= 12px')
  expect(storedVariableValue(store, 'size')).toBe(8)
  value.press('Enter')
  await settleSwap(panel)
  expect(storedVariableValue(store, 'size')).toEqual({
    expression: 'FORMULA',
    type: 'FLOAT',
    value: { operator: 'multiply', operands: [{ aliasId: base.id }, 3] }
  })
  expect(variableRow('size').textContent).toContain('12px')

  value.fill('1 / 0')
  await settleSwap(panel)
  expect(value.content.getAttribute('aria-invalid')).toBe('false')
  value.press('Enter')
  await settleSwap(panel)
  expect(value.content.getAttribute('aria-invalid')).toBe('true')
  expect(need('token-inspector').textContent).toContain('Cannot divide by zero')
  expect(variableRow('size').textContent).toContain('12px')
  value.press('Escape')
  await settleSwap(panel)
  expect(value.text()).toContain('* 3')

  value.fill('base')
  value.press('Enter')
  await settleSwap(panel)
  expect(storedVariableValue(store, 'size')).toEqual({ aliasId: base.id })
  expect(value.pills()).toHaveLength(1)
  value.fill('16')
  value.press('Enter')
  await settleSwap(panel)
  expect(storedVariableValue(store, 'size')).toBe(16)
})

test('a true/false value keeps its switch until a formula is asked for', async () => {
  const { store } = formulaStore()
  const panel = await open(store)
  await clickRow(panel, variableRow('visible'))
  const inspector = () => need('token-inspector')
  const toggle = () => inspector().querySelector<HTMLElement>('[role=switch]')
  expect(toggle()?.getAttribute('aria-checked')).toBe('true')
  expect(inspector().querySelector('.cm-editor')).toBeNull()

  pressMouse(button(inspector(), 'Use a formula'))
  await settleSwap(panel)
  const value = formulaField('Value')
  expect(inspector().querySelector('[role=switch]')).toBeNull()
  value.fill('not {enabled}')
  await settleSwap(panel)
  expect(value.result()).toBe('= false')
  value.press('Enter')
  await settleSwap(panel)
  expect(variableRow('visible').textContent).toContain('false')

  value.fill('{size} > 4')
  await settleSwap(panel)
  expect(value.pills()).toHaveLength(1)
  expect(value.result()).toBe('= true')
  value.press('Enter')
  await settleSwap(panel)
  expect(variableRow('visible').textContent).toContain('true')
  expect(storedVariableValue(store, 'visible')).toMatchObject({ expression: 'FORMULA' })

  value.fill('false')
  value.press('Enter')
  await settleSwap(panel)
  expect(storedVariableValue(store, 'visible')).toBe(false)
  expect(toggle()?.getAttribute('aria-checked')).toBe('false')
})

test('references are atomic pills with editable operators and plain source on copy', async () => {
  const { store } = formulaStore()
  const panel = await open(store)
  await clickRow(panel, variableRow('size'))
  const value = formulaField('Value')
  value.fill('{base} * 2')
  await settleSwap(panel)
  expect(value.pills().map((pill) => pill.textContent)).toEqual(['base'])
  expect(value.content.textContent).not.toContain('{')

  value.view.dispatch({ selection: { anchor: 0, head: value.text().length } })
  const clipboard = new DataTransfer()
  value.content.dispatchEvent(
    new ClipboardEvent('copy', { clipboardData: clipboard, bubbles: true, cancelable: true })
  )
  expect(clipboard.getData('text/plain')).toBe('{base} * 2')

  value.fill('{base}')
  pressKey(value.content, 'Backspace', { key: 'Backspace', keyCode: 8 })
  await settleSwap(panel)
  expect(value.pills()).toHaveLength(0)
  expect(value.text()).toBe('')

  // A paste is one undoable edit, and typing after it another.
  const pasted = new DataTransfer()
  pasted.setData('text/plain', '{base} + 1')
  value.content.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true })
  )
  await settleSwap(panel)
  expect(value.text()).toBe('{base} + 1')
  // History groups edits made in quick succession; a person's typing follows a paste later.
  await wait(600)
  typeText(value.view, '0')
  await settleSwap(panel)
  expect(value.result()).toBe('= 14px')
  modUndo(value.content)
  await settleSwap(panel)
  expect(value.result()).toBe('= 5px')
  modUndo(value.content, true)
  await settleSwap(panel)
  expect(value.result()).toBe('= 14px')
  value.view.dispatch({ selection: { anchor: 0 } })
  typeText(value.view, '2 * ')
  await settleSwap(panel)
  expect(value.result()).toBe('= 18px')
  // Typing an operator offers the variables; the first Escape only closes that list.
  await wait(80)
  expect(completions().length).toBeGreaterThan(0)
  value.press('Escape')
  value.press('Enter')
  await settleSwap(panel)
  expect(variableRow('size').textContent).toContain('18px')
})

test('the variable picker shows the numeric value of the edited mode', async () => {
  const { store, collection, base, size } = formulaStore()
  const dense = store.graph.createMode(collection.id, 'Dense')
  if (!dense) throw new Error('The mode was not added')
  store.updateVariableValue(base.id, dense, 2)
  store.updateVariableValue(size.id, dense, 8)
  const panel = await open(store)
  await clickRow(panel, variableRow('size'))

  const denseField = formulaField('Dense')
  denseField.fill('{base} * 2')
  await settleSwap(panel)
  expect(denseField.pills().map((pill) => pill.textContent)).toEqual(['base'])
  expect(denseField.result()).toBe('= 4px')

  await openPopup(panel, button(need('token-inspector'), 'Dense: Use a variable'))
  const list = dialogNamed('Dense: Use a variable')
  if (!list) throw new Error('The variable picker did not open')
  expect(optionTexts(list)).toContain('base2px')
  expect(optionTexts(list)).not.toContain('base4px')
})

test('long values span lines', async () => {
  const { store } = formulaStore()
  const panel = await open(store)
  await clickRow(panel, variableRow('size'))
  const value = formulaField('Value')
  value.fill('{base} * 2')
  value.press('Enter', { shiftKey: true })
  await settleSwap(panel)
  value.view.dispatch(value.view.state.replaceSelection('+ {base}'))
  await settleSwap(panel)
  expect(value.content.querySelectorAll('.cm-line')).toHaveLength(2)
  value.press('Enter')
  await settleSwap(panel)
  expect(variableRow('size').textContent).toContain('12px')
})

/** The completion options listed under the open field. */
function completions(): string[] {
  return [...document.querySelectorAll('.cm-tooltip-autocomplete [role=option]')].map(
    (option) => option.textContent?.trim() ?? ''
  )
}

/** Waits for the completion list to settle on the typed text. */
async function completionsAfterTyping(
  panel: Awaited<ReturnType<typeof open>>,
  value: ReturnType<typeof formulaField>,
  text: string
): Promise<string[]> {
  typeText(value.view, text)
  await wait(80)
  await settleSwap(panel)
  return completions()
}

test('completion inserts a reference and the table shows the result', async () => {
  const { store } = formulaStore()
  const panel = await open(store)
  await clickRow(panel, variableRow('size'))
  const value = formulaField('Value')
  value.fill('2 * ')
  expect((await completionsAfterTyping(panel, value, 'ba')).some((o) => /base/.test(o))).toBe(true)
  value.press('Enter')
  await settleSwap(panel)
  expect(value.pills()).toHaveLength(1)
  value.press('Enter')
  await settleSwap(panel)
  expect(variableRow('size').textContent).toContain('8px')
  expect(variableRow('size').textContent).not.toContain('{')

  value.fill('{b')
  await completionsAfterTyping(panel, value, 'a')
  expect(completions().some((option) => /base/.test(option))).toBe(true)
  // The first Escape closes the list and keeps the text; the next one gives the value back.
  value.press('Escape')
  await settleSwap(panel)
  expect(completions()).toEqual([])
  expect(value.text()).toBe('{ba')
  value.press('Escape')
  await settleSwap(panel)
  expect(value.pills()).toHaveLength(1)
})

test('completion offers functions where a name goes and inserts the call', async () => {
  const { store } = formulaStore()
  const panel = await open(store)
  await clickRow(panel, variableRow('size'))
  const value = formulaField('Value')
  value.fill('2 * ')
  expect((await completionsAfterTyping(panel, value, 'i')).some((o) => o.startsWith('if'))).toBe(
    true
  )
  value.press('Enter')
  await settleSwap(panel)
  expect(value.text()).toBe('2 * if(')

  value.fill('tex')
  expect((await completionsAfterTyping(panel, value, 't')).some((o) => o.startsWith('text'))).toBe(
    true
  )
  // Inside braces only variables are named, never functions.
  value.fill('{tru')
  expect(
    (await completionsAfterTyping(panel, value, 't')).some((o) => o.startsWith('truthy'))
  ).toBe(false)
})

test('a CSS expression is added beside the value and shows in the stylesheet', async () => {
  const { store } = formulaStore()
  const panel = await open(store)
  await clickRow(panel, variableRow('size'))
  const inspector = () => need('token-inspector')
  const toggle = () => need('variables-css-expression')
  expect(inspector().querySelector('.cm-content[aria-label="CSS expression"]')).toBeNull()
  expect(toggle().getAttribute('aria-pressed')).toBe('false')

  pressMouse(toggle())
  await settleSwap(panel)
  const css = formulaField('CSS expression')
  css.fill('clamp(1rem, 4vw, 2rem)')
  await settleSwap(panel)
  css.press('Enter')
  await settleSwap(panel)
  await wait(100)
  expect(need('token-output').textContent).toContain('clamp(1rem, 4vw, 2rem)')
  expect(storedVariableValue(store, 'size')).toBe(8)
})

test('a CSS expression completes functions and token names as var() pills, and reports what it cannot use', async () => {
  const { store } = formulaStore()
  const panel = await open(store)
  await clickRow(panel, variableRow('size'))
  pressMouse(need('variables-css-expression'))
  await settleSwap(panel)
  const css = formulaField('CSS expression')
  const alert = () => need('token-inspector').querySelector('[role=alert]')?.textContent

  expect((await completionsAfterTyping(panel, css, 'cla')).some((o) => o.startsWith('clamp'))).toBe(
    true
  )
  css.press('Enter')
  await settleSwap(panel)
  const typed = await completionsAfterTyping(panel, css, '1rem, var(')
  expect(typed.some((option) => option.startsWith('--base'))).toBe(true)
  expect(typed.some((option) => option.startsWith('clamp'))).toBe(false)
  css.press('Enter')
  await settleSwap(panel)
  typeText(css.view, ', 2rem)')
  await settleSwap(panel)
  expect(css.pills().map((pill) => pill.textContent)).toEqual(['--base'])
  css.press('Enter')
  await wait(100)
  await settleSwap(panel)
  expect(need('token-output').textContent).toContain('clamp(1rem, var(--base), 2rem)')

  css.fill('var(--missing)')
  await settleSwap(panel)
  expect(css.content.getAttribute('aria-invalid')).toBe('false')
  css.press('Enter')
  await settleSwap(panel)
  expect(alert()).toBe('No token is named --missing')
  css.fill('var(--missing) ')
  await settleSwap(panel)
  expect(alert()).toBeUndefined()
})

test('redo preserves the selection restored after an external value update', async () => {
  const { store, size, collection } = formulaStore()
  store.updateVariableValue(size.id, collection.defaultModeId, 1234)
  const panel = await open(store)
  await clickRow(panel, variableRow('size'))
  const value = formulaField('Value')
  expect(value.text()).toBe('1234')
  value.view.focus()
  value.view.dispatch({ selection: { anchor: 1, head: 2 } })

  store.updateVariableValue(size.id, collection.defaultModeId, 5678)
  await settleSwap(panel)
  expect(value.text()).toBe('5678')
  modUndo(value.content)
  await settleSwap(panel)
  expect(value.text()).toBe('1234')
  modUndo(value.content, true)
  await settleSwap(panel)
  expect(value.text()).toBe('5678')

  typeText(value.view, '9')
  await settleSwap(panel)
  expect(value.text()).toBe('5978')
  value.press('Enter')
  await settleSwap(panel)
  expect(storedVariableValue(store, 'size')).toBe(5978)
})
