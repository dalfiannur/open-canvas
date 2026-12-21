import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { createSlots, defineComponent, h, ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import { pressMouse, settleFully } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/**
 * One section that follows the selection: a rectangle's has no action, a frame's offers to remove
 * its auto layout. Its action slot is there only for the frame, as a template's `v-if` on a slot
 * makes it.
 */
const SelectionSection = defineComponent({
  setup() {
    const container = ref(false)
    return () =>
      h('div', [
        h(
          AppButton,
          { onClick: () => (container.value = !container.value) },
          () => 'Switch selection'
        ),
        h(
          PanelSection,
          { label: container.value ? 'Auto layout' : 'Layout' },
          createSlots(
            {
              default: () => [h('p', container.value ? 'Frame selection' : 'Rectangle selection')]
            },
            [
              container.value
                ? {
                    name: 'actions',
                    fn: () => [h(IconButton, { label: 'Remove auto layout', active: true })]
                  }
                : undefined
            ]
          )
        )
      ])
  }
})

test('a section’s actions follow the selection: they appear for a frame and go for a rectangle', async () => {
  mounted = await mountInStore(SelectionSection)
  const page = mounted
  const buttons = () =>
    [...page.root.querySelectorAll('button')].map((element) => element.getAttribute('aria-label'))
  await settleFully(page)

  expect(section(page.root, 'Layout').textContent).toContain('Rectangle selection')
  expect(buttons()).not.toContain('Remove auto layout')

  pressMouse(button(page.root, 'Switch selection'))
  await settleFully(page)
  const framed = section(page.root, 'Auto layout')
  expect(framed.textContent).toContain('Frame selection')
  expect(button(framed, 'Remove auto layout').isConnected).toBe(true)
  expect(page.root.querySelector('section[aria-label=Layout]')).toBeNull()

  pressMouse(button(page.root, 'Switch selection'))
  await settleFully(page)
  expect(buttons()).not.toContain('Remove auto layout')
  expect(section(page.root, 'Layout').textContent).toContain('Rectangle selection')
})
