import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import EditorToolbar from '@/components/toolbar/EditorToolbar.vue'

import { pressKey, settleFully } from '#tests/helpers/components/interact'
import { byTestId } from '#tests/helpers/components/libraries'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: { unmount(): void } | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

test('toolbar arrows move focus without selecting a tool', async () => {
  const panel = await mountInStore(EditorToolbar)
  mounted = panel
  await settleFully(panel)
  const toolbar = byTestId('toolbar')
  expect(toolbar.getAttribute('role')).toBe('toolbar')
  const buttons = [...toolbar.querySelectorAll<HTMLElement>('button')]
  const first = expectDefined(buttons[0], 'first button')
  const second = expectDefined(buttons[1], 'second button')
  const last = expectDefined(buttons.at(-1), 'last button')
  first.focus()
  const previousTool = panel.store.state.activeTool

  pressKey(first, 'ArrowRight')
  await settleFully(panel)
  expect(document.activeElement).toBe(second)
  expect(panel.store.state.activeTool).toBe(previousTool)

  pressKey(second, 'End')
  await settleFully(panel)
  expect(document.activeElement).toBe(last)

  pressKey(last, 'Home')
  await settleFully(panel)
  expect(document.activeElement).toBe(first)
})
