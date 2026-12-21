import { expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

import { openPopup, pressKey, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { button } from '#tests/helpers/components/query'
import {
  clickRow,
  fieldNamed,
  need,
  seedMotionVariables,
  settleSwap,
  storedVariableValue,
  typeAndCommit,
  useVariablesDialog,
  variableRow
} from '#tests/helpers/components/variables'

const open = useVariablesDialog()

async function openMotion() {
  const store = createEditorStore()
  seedMotionVariables(store)
  const panel = await open(store)
  return { panel, store }
}

test('a timing reads and edits in milliseconds and is stored in seconds', async () => {
  const { panel, store } = await openMotion()
  expect(variableRow('fast').textContent).toContain('150ms')
  await clickRow(panel, variableRow('fast'))
  const field = fieldNamed(need('token-inspector'), 'Value')
  expect(field.value).toBe('150')
  await typeAndCommit(panel, field, '250')
  expect(storedVariableValue(store, 'fast')).toBe(0.25)
  expect(variableRow('fast').textContent).toContain('250ms')
})

test('an easing opens Figma’s editor, where presets, handles and the bezier field edit it', async () => {
  const { panel, store } = await openMotion()
  const stored = () => storedVariableValue(store, 'standard')
  expect(variableRow('standard').textContent).toContain('Ease in and out')
  await clickRow(panel, variableRow('standard'))
  await openPopup(panel, need('easing-field'))
  const editor = need('easing-editor')
  const bezier = () => fieldNamed(editor, 'Bezier')
  expect(bezier().value).toBe('0.42, 0, 0.58, 1')

  pressKey(need('easing-handle-first'), 'ArrowUp')
  await settleFully(panel)
  expect(stored()).toEqual({
    easing: 'CUSTOM_CUBIC',
    bezier: { x1: 0.42, y1: 0.01, x2: 0.58, y2: 1 }
  })

  await typeAndCommit(panel, bezier(), '0.42, 0, 1, 1')
  expect(stored()).toMatchObject({ easing: 'EASE_IN' })
  pressMouse(need('easing-flip'))
  await settleFully(panel)
  expect(stored()).toMatchObject({ easing: 'OUT_CUBIC' })

  pressMouse(button(editor, 'Spring'))
  await settleFully(panel)
  expect(stored()).toMatchObject({ easing: 'GENTLE_SPRING' })
  pressKey(need('easing-handle-bounce'), 'ArrowUp')
  await settleSwap(panel)
  expect(stored()).toEqual({
    easing: 'CUSTOM_SPRING',
    spring: { stiffness: 100, damping: 14.8, mass: 1 }
  })
  expect(variableRow('standard').textContent).toContain('spring(0.26)')
})
