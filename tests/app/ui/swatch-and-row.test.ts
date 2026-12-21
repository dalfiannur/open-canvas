import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { defineComponent, h } from 'vue'

import type { Fill } from '@open-pencil/scene-graph'

import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import FillSwatchTrigger from '@/components/ui/paint/FillSwatchTrigger.vue'

import { openPopup, pressKey, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const FILL: Fill = {
  type: 'SOLID',
  color: { r: 0.5, g: 0.25, b: 0.9, a: 1 },
  opacity: 1,
  visible: true
}

test('swatch trigger forwards a popover trigger its live state and closes on Escape', async () => {
  const Fixture = defineComponent({
    render: () =>
      h(PopoverRoot, null, () => [
        h(PopoverTrigger, { asChild: true }, () =>
          h(FillSwatchTrigger, { fill: FILL, label: 'Fill' })
        ),
        h(PopoverPortal, null, () =>
          h(PopoverContent, { sideOffset: 8 }, () => 'Swatch trigger composition')
        )
      ])
  })
  const panel = await mountInStore(Fixture)
  mounted = panel
  const trigger = button(panel.root, 'Fill')
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(trigger.getAttribute('data-slot')).toBe('swatch-trigger')

  await openPopup(panel, trigger)
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  expect(trigger.getAttribute('data-state')).toBe('open')
  expect(document.body.textContent).toContain('Swatch trigger composition')

  // Escape closes the popover only once its content is up and listening for it.
  const content = document.querySelector('[role="dialog"]')
  pressKey(content ?? document.body, 'Escape')
  await settleFully(panel)
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(trigger.getAttribute('data-state')).toBe('closed')
})

test('an action row is a focusable button that acts on click and not while disabled', async () => {
  const pressed: string[] = []
  const Fixture = defineComponent({
    render: () =>
      h('div', [
        h(AppActionRow, { onClick: () => pressed.push('open') }, () => 'Local MCP connection'),
        h(
          AppActionRow,
          { disabled: true, onClick: () => pressed.push('disabled') },
          () => 'Unavailable connection'
        )
      ])
  })
  const panel = await mountInStore(Fixture)
  mounted = panel
  const row = button(panel.root, 'Local MCP connection')
  // A row that kept a negative tab index or no button type would drop out of Tab order or submit forms.
  expect(row.tabIndex).toBe(0)
  expect(row.type).toBe('button')
  row.focus()
  expect(document.activeElement).toBe(row)
  row.click()
  expect(pressed).toEqual(['open'])

  const disabled = button(panel.root, 'Unavailable connection')
  expect(disabled.disabled).toBe(true)
  disabled.click()
  expect(pressed).toEqual(['open'])
})
